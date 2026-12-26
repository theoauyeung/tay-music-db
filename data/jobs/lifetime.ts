#!/usr/bin/env node
/**
 * Publish the Lifetime page's annual edition when one is due, and do nothing on every other
 * day. Each edition is worked out afresh from the whole archive. Reads the listening tables
 * only; writes to the "lifetime" storage bucket. A final edition is never replaced.
 *
 * Usage: npx tsx --tsconfig tsconfig.workers.json data/jobs/lifetime.ts [--local=folder] [--now=2028-01-01T18:00:00Z] [--refresh]
 *   --local    keep the files in a folder instead: for a preview, nothing is uploaded
 *   --now      pretend it is this moment; only with --local
 *   --refresh  make the preliminary first edition again
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { attributeListens, normName } from '@/analytics/site/attribution'
import { loadAttribution, SPOTIFY_CREDIT_COLUMNS } from '@/analytics/site/attribution-data'
import { coverKey } from '@/analytics/site/eras/build'
import { META_FILE, readFile } from '@/analytics/site/eras/store'
import type { EraMeta } from '@/analytics/site/eras/types'
import { buildLifetime, problems, SHOWN, type SongSource } from '@/analytics/site/lifetime/build'
import { dueAt, editionsDue } from '@/analytics/site/lifetime/editions'
import { visible } from '@/analytics/site/lifetime/hidden'
import { archiveOf, editionsIn, fileOf, lifetimeStore, type LifetimeStore } from '@/analytics/site/lifetime/store'
import type { LifetimeArchive } from '@/analytics/site/lifetime/types'
import { addPictures, type Pictured } from '@/data/artwork/finder'
import { fetchAll } from '@/data/database/fetch-all'
import { createServerClient } from '@/data/database/server'
import { getTimezone } from '@/data/database/settings'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const LOCAL = args.local as string | undefined
if (args.now && !LOCAL) throw new Error('--now is for local previews only')

function folder(dir: string): LifetimeStore {
  const read = (name: string) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : null)
  return {
    list: async () => (existsSync(dir) ? editionsIn(readdirSync(dir)) : []),
    edition: async e => read(fileOf(e)),
    archive: async e => read(archiveOf(e)),
    save: async (edition, archive) => {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, archiveOf(edition)), JSON.stringify(archive), { mode: 0o600 })
      writeFileSync(join(dir, fileOf(edition)), JSON.stringify(edition), { mode: 0o600, flag: edition.status === 'final' ? 'wx' : 'w' })
    },
  }
}

async function main() {
  const db = createServerClient(), timezone = await getTimezone(), now = args.now ? new Date(args.now) : new Date()
  const store = LOCAL ? folder(LOCAL) : lifetimeStore(db)
  const kept = await store.list()
  const due = editionsDue(now, timezone, 'refresh' in args ? kept.filter(e => e.status === 'final') : kept)
  if (!due.length) return console.log('No lifetime edition is due')

  // A final edition waits for a sync that ended after the year's last plays had time to arrive
  const newest = due[due.length - 1]
  if (newest.status === 'final' && !LOCAL) {
    const { data, error } = await db.from('sync_log').select('completed_at').eq('status', 'completed').order('completed_at', { ascending: false }).limit(1).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data || new Date(data.completed_at) < dueAt(newest.year, timezone)) throw new Error(`The ${newest.year} edition waits for the next sync`)
  }

  const [attribution, meta, rows, count, records] = await Promise.all([
    loadAttribution(db),
    readFile<EraMeta>(db, META_FILE),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    fetchAll<any>(() => db.from('listens')
      .select(`id, listened_at, track_name, artist_name, artist_mbid, recording_mbid, album_name, release_group_mbid, ${SPOTIFY_CREDIT_COLUMNS}`)
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
    db.from('listens').select('id', { count: 'exact', head: true }),
    fetchAll<{ release_group_mbid: string; artwork_url: string }>(() => db.from('albums').select('release_group_mbid, artwork_url').not('artwork_url', 'is', null).order('release_group_mbid')),
  ])
  if (count.error || count.count !== rows.length) throw new Error(`Read ${rows.length} plays of ${count.count ?? 'an unknown number'}: not published`)
  if (!meta) throw new Error('No genres have been saved yet: run data/jobs/eras.ts first')
  const plays = rows.filter(r => !attribution.skipped.has(r.id))
  const credits = attributeListens(plays, attribution.catalogue, attribution.config)

  const sleeves = new Map(records.map(r => [r.release_group_mbid, r.artwork_url]))
  const cover = (s: SongSource) => (s.group && sleeves.get(s.group)) || (s.album && meta.covers[coverKey(s.artist, s.album)]) || null

  const finals = new Set(kept.filter(e => e.status === 'final').map(e => e.year))
  for (const { year, status } of due) {
    const previous: LifetimeArchive | null = finals.has(year - 1) ? await store.archive({ year: year - 1, status: 'final' }) : null
    if (finals.has(year - 1) && !previous) throw new Error(`The ${year - 1} edition cannot be read: nothing to compare with`)
    const built = buildLifetime({ year, status, timezone, now, plays, credits, previous, tags: name => meta.artists[normName(name)]?.tags ?? [] })
    const wrong = problems(built)
    if (wrong.length) throw new Error(`Not published: ${wrong.join('; ')}`)

    // What the page unfolds gets a picture; the rest only one that is already known
    const { edition, archive, sources } = built, seen = visible(archive)
    const top = <T extends { key: string }>(all: T[], shown: T[]) => { const keys = new Set([...all.slice(0, SHOWN), ...shown.slice(0, SHOWN)].map(r => r.key)); return all.filter(r => keys.has(r.key)) }
    const pictures: Pictured[] = [
      ...top(archive.artists, seen.artists).map(a => ({ entity_type: 'artist', entity_id: a.key, name: a.name, artist_name: a.name })),
      ...top(archive.songs, seen.songs).map(x => { const from = sources.get(x.key)!; return { entity_type: 'track', entity_id: x.key, name: from.title, artist_name: from.artist } }),
    ]
    await addPictures(db, pictures)
    const found = new Map(pictures.map(p => [`${p.entity_type}|${p.entity_id}`, p.image_url ?? null]))
    for (const a of archive.artists) a.image = found.get(`artist|${a.key}`) ?? meta.artists[normName(a.name)]?.photo ?? null
    for (const x of archive.songs) x.image = found.get(`track|${x.key}`) ?? cover(sources.get(x.key)!)
    edition.artists = archive.artists.slice(0, SHOWN)
    edition.songs = archive.songs.slice(0, SHOWN)

    await store.save(edition, archive)
    if (status === 'final') finals.add(year)
    console.log(`Lifetime ${year} (${status}) ${LOCAL ? 'kept locally' : 'published'}: ${edition.plays} plays, ${archive.artists.length} artists, ${archive.songs.length} songs, ${pictures.filter(p => !p.image_url).length} pictures missing`)
  }
}

main().catch(err => { console.error(err); process.exit(1) })
