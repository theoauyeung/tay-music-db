#!/usr/bin/env node
/**
 * Prepare the Musical Eras page: read the whole archive, look up what is new
 * (genres, portraits, covers), work out every quarter and store the result as
 * one file. Reads the listening tables only; writes to the "eras" storage bucket.
 *
 * Usage: npx tsx --tsconfig tsconfig.workers.json data/jobs/eras.ts [--local=folder] [--no-lookups] [--genres=400] [--max-minutes=20]
 *   --local   keep both files in a folder instead: for a preview, nothing is uploaded
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { attributeListens, normName } from '@/analytics/site/attribution'
import { loadAttribution, SPOTIFY_CREDIT_COLUMNS } from '@/analytics/site/attribution-data'
import { buildEras, mapsToSound, missing, type EraPlay } from '@/analytics/site/eras/build'
import { ARCHIVE_FILE, META_FILE, readFile, writeFile } from '@/analytics/site/eras/store'
import type { EraArchive, EraMeta } from '@/analytics/site/eras/types'
import { aggregateArtists } from '@/analytics/site/rankings'
import { findDeezerAlbum, findDeezerArtistByName, isDeezerPlaceholder } from '@/data/artwork/deezer'
import { getItunesAlbumArt } from '@/data/artwork/itunes'
import { fetchAll } from '@/data/database/fetch-all'
import { createServerClient } from '@/data/database/server'
import { getTimezone } from '@/data/database/settings'
import { tagsByName } from '@/data/musicbrainz/artist-tags'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const LOCAL = args.local as string | undefined
const DEADLINE = Date.now() + Number(args['max-minutes'] ?? 20) * 60_000
/** New artists to look up per run, most played first: 600 cover 97% of the time, the rest can follow. */
const GENRES = Number(args.genres ?? 400)
const inTime = () => Date.now() < DEADLINE

async function main() {
  const db = createServerClient(), timezone = await getTimezone()
  const read = async <T extends EraArchive | EraMeta>(name: string): Promise<T | null> =>
    LOCAL ? (existsSync(join(LOCAL, name)) ? JSON.parse(readFileSync(join(LOCAL, name), 'utf8')) : null) : readFile<T>(db, name)
  const write = async (name: string, value: EraArchive | EraMeta) => {
    if (!LOCAL) return writeFile(db, name, value)
    mkdirSync(LOCAL, { recursive: true })
    writeFileSync(join(LOCAL, `${name}.tmp`), JSON.stringify(value), { mode: 0o600 })
    renameSync(join(LOCAL, `${name}.tmp`), join(LOCAL, name))
  }

  const [attribution, rows] = await Promise.all([
    loadAttribution(db),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchAll<any>(() => db.from('listens')
      .select(`id, listened_at, track_name, artist_name, artist_mbid, recording_mbid, album_name, release_group_mbid, duration_ms, source, ${SPOTIFY_CREDIT_COLUMNS}`)
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
  ])
  const counted = rows.filter(r => !attribution.skipped.has(r.id))
  const credits = attributeListens(counted, attribution.catalogue, attribution.config)
  const plays: EraPlay[] = counted.map(r => {
    const history = r.source === 'spotify_history'
    const d = attribution.durations.byId.get(r.id)
    return { ...r, ms: d ? d.ms : r.duration_ms, measured: history || d?.measured === true }
  })
  console.log(`${plays.length} plays`)

  const meta: EraMeta = (await read<EraMeta>(META_FILE)) ?? { artists: {}, covers: {} }
  // Portraits the site already has, chosen or checked, go before a new search by name
  const known = await fetchAll<{ artist_name: string; photo_url: string | null; image_broken: boolean | null }>(() => db.from('artists').select('artist_name, photo_url, image_broken').not('photo_url', 'is', null).order('artist_mbid'))
  const own = new Map(known.filter(a => !a.image_broken && !isDeezerPlaceholder(a.photo_url!)).map(a => [normName(a.artist_name), a.photo_url!]))
  const build = () => buildEras(plays, credits, { ...meta, artists: { ...meta.artists, ...Object.fromEntries([...own].map(([k, photo]) => [k, { ...meta.artists[k], photo }])) } }, timezone)

  if (!('no-lookups' in args)) {
    // ── Genres, most played artists first ──
    const ms = new Map(plays.map(p => [p.id, p.ms]))
    const artists = aggregateArtists(credits, ms).sort((a, b) => b.shareMs - a.shareMs)
    const todo = artists.filter(a => !meta.artists[normName(a.name)]?.tags).slice(0, GENRES)
    let refused = 0
    for (let i = 0; i < todo.length && inTime() && refused < 5;) {
      const names = todo.slice(i, i + 8).map(a => a.name)
      const found = await tagsByName(names)
      if (!found) { refused++; await new Promise(r => setTimeout(r, 20_000)); continue } // busy: wait, then ask again
      refused = 0
      i += 8
      for (const n of names) {
        const a = found.get(n), tags = (a?.tags ?? []).filter(t => t.count > 0).sort((x, y) => y.count - x.count).slice(0, 20)
        meta.artists[normName(n)] = { ...meta.artists[normName(n)], mbid: a?.id ?? null, tags, source: mapsToSound(tags) ? 'artist-tags' : null }
      }
      if (i % 40 === 0) { await write(META_FILE, meta); console.log(`  genres ${Math.min(i, todo.length)}/${todo.length}`) }
    }
    // Without usable tags, the genre of the artist's most played album stands in
    const albumOf = new Map<string, Map<string, number>>()
    const leadOf = new Map(credits.filter(c => c.role === 'primary').map(c => [c.listen_id, c.artist_name]).reverse() as Array<[string, string]>)
    for (const p of plays) {
      const n = leadOf.get(p.id)
      if (!n || !p.album_name) continue
      const m = albumOf.get(n) ?? albumOf.set(n, new Map()).get(n)!
      m.set(p.album_name, (m.get(p.album_name) ?? 0) + p.ms)
    }
    for (const a of artists) {
      const known = meta.artists[normName(a.name)]
      if (!known?.tags || known.source || known.tried || !inTime()) continue
      const album = [...(albumOf.get(a.name) ?? [])].sort((x, y) => y[1] - x[1])[0]?.[0]
      const hit = album ? await findDeezerAlbum(a.name, album, true) : null
      if (hit === undefined) continue
      const tags = (hit?.genres ?? []).map(name => ({ name: name.replace(/^Rap\/Hip Hop$/, 'hip hop').replace(/^Films\/Games$/, 'soundtrack'), count: 1 }))
      Object.assign(known, mapsToSound(tags) ? { tags, source: 'album-genre' } : {}, { tried: true })
    }
    await write(META_FILE, meta)

    // ── Pictures for what the page shows ──
    const { photos, covers } = missing(build(), meta)
    console.log(`  ${photos.length} portraits and ${covers.length} covers to find`)
    const each = async <T>(items: T[], f: (x: T) => Promise<void>) => { let i = 0; await Promise.all([1, 2, 3, 4].map(async () => { while (i < items.length && inTime()) { await f(items[i++]); await new Promise(r => setTimeout(r, 250)) } })) }
    await each(photos, async name => {
      const k = normName(name)
      const photo = (await findDeezerArtistByName(name))?.photoUrl ?? null
      meta.artists[k] = { ...(meta.artists[k] ?? {}), photo } as EraMeta['artists'][string]
    })
    await each(covers, async ([key, { artist, album }]) => {
      const hit = await findDeezerAlbum(artist, album)
      if (hit === undefined) return
      meta.covers[key] = hit?.cover ?? (await getItunesAlbumArt(artist, album))?.artworkUrl ?? null
    })
    await write(META_FILE, meta)
  }

  const archive = build()
  await write(ARCHIVE_FILE, archive)
  const s = Object.values(meta.artists)
  console.log(`${archive.chapters.length} chapters, ${Math.round(archive.ms / 60000)} minutes, ${Math.round(archive.measured * 100)}% measured, genres for ${(archive.classified * 100).toFixed(1)}% of the time (${s.filter(a => a.source === 'artist-tags').length} artists by their own tags, ${s.filter(a => a.source === 'album-genre').length} by an album, ${s.filter(a => !a.source).length} unknown), ${Math.round(JSON.stringify(archive).length / 1024)} KB`)
}

main().catch(err => { console.error(err); process.exit(1) })
