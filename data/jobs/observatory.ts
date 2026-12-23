#!/usr/bin/env node
/**
 * Publish a model's result for the Observatory: check that it passed its test, add
 * pictures, and store it as one file. Reads the listening tables only; writes to the
 * "observatory" storage bucket. A result that failed is not stored, so the last good one stays.
 *
 * First, in analytics/models:  python -m observatory.obsession_analysis result.json
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/observatory.ts --file=result.json [--local=folder]
 *   --local   keep the file in a folder instead: for a preview, nothing is uploaded
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { normName } from '@/analytics/site/attribution'
import { coverKey } from '@/analytics/site/eras/build'
import { META_FILE, readFile } from '@/analytics/site/eras/store'
import type { EraMeta } from '@/analytics/site/eras/types'
import { publishable, type Envelope } from '@/analytics/site/observatory/schemas'
import { BUCKET, fileOf } from '@/analytics/site/observatory/store'
import { findDeezerAlbum, findDeezerArtistByName, findDeezerSongCover, isDeezerPlaceholder } from '@/data/artwork/deezer'
import { getItunesAlbumArt } from '@/data/artwork/itunes'
import { fetchAll } from '@/data/database/fetch-all'
import { readJson, writeJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const LOCAL = args.local as string | undefined
const FEATURE = 'obsession_analysis'
type Result = Envelope<typeof FEATURE>

async function main() {
  const result = JSON.parse(readFileSync(args.file, 'utf8')) as Result
  if (!LOCAL && !publishable(FEATURE, result)) {
    throw new Error(`Not published, the last good result stays: ${result.validation?.checks.filter(c => !c.passed).map(c => `${c.name} ${c.value}, needs ${c.required}`).join('; ') || 'the result has the wrong shape'}`)
  }

  const db = createServerClient()
  const target = LOCAL && join(LOCAL, fileOf(FEATURE))
  const before = target ? (existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) as Result : null) : await readJson<Result>(db, BUCKET, fileOf(FEATURE))
  const [meta, artists, listens] = await Promise.all([
    readFile<EraMeta>(db, META_FILE),
    fetchAll<{ artist_name: string; photo_url: string; image_broken: boolean | null }>(() => db.from('artists').select('artist_name, photo_url, image_broken').not('photo_url', 'is', null).order('artist_mbid')),
    fetchAll<{ track_name: string; artist_name: string; album_name: string }>(() => db.from('listens').select('track_name, artist_name, album_name').not('album_name', 'is', null).order('listened_at').order('id')),
  ])
  // Portraits chosen or checked on the site go first, then those Musical Eras found
  const own = new Map(artists.filter(a => !a.image_broken && !isDeezerPlaceholder(a.photo_url)).map(a => [normName(a.artist_name), a.photo_url]))
  const known = new Map((before?.result.episodes ?? []).filter(e => e.image_url).map(e => [`${e.entity_type}|${e.entity_id}`, e.image_url!]))
  const songKey = (artist: string, title: string) => `${normName(artist)}|${normName(title)}`
  const albums = new Map<string, Map<string, number>>()
  for (const l of listens) {
    const k = songKey(l.artist_name, l.track_name), m = albums.get(k) ?? albums.set(k, new Map()).get(k)!
    m.set(l.album_name, (m.get(l.album_name) ?? 0) + 1)
  }

  async function portrait(name: string): Promise<string | null> {
    const k = normName(name)
    return own.get(k) ?? meta?.artists[k]?.photo ?? (await findDeezerArtistByName(name))?.photoUrl ?? null
  }
  /** The cover of the album the song is played from most; another of its albums when that one has none. */
  async function cover(artist: string, title: string): Promise<string | null> {
    const from = [...(albums.get(songKey(artist, title)) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([album]) => album)
    for (const album of from) { const url = meta?.covers[coverKey(artist, album)]; if (url) return url }
    for (const album of from) {
      const url = (await findDeezerAlbum(artist, album))?.cover ?? (await getItunesAlbumArt(artist, album))?.artworkUrl
      if (url) return url
    }
    return findDeezerSongCover(artist, title)
  }

  const found = new Map<string, string | null>()
  const todo = [...new Map(result.result.episodes.map(e => [`${e.entity_type}|${e.entity_id}`, e]))]
  let next = 0
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (next < todo.length) {
      const [k, e] = todo[next++]
      found.set(k, e.entity_type === 'artist' ? await portrait(e.name) : known.get(k) ?? await cover(e.artist_name, e.name))
    }
  }))
  for (const e of result.result.episodes) e.image_url = found.get(`${e.entity_type}|${e.entity_id}`) ?? null

  if (target) {
    mkdirSync(LOCAL!, { recursive: true })
    writeFileSync(target, JSON.stringify(result), { mode: 0o600 })
  } else await writeJson(db, BUCKET, fileOf(FEATURE), result)
  const missing = result.result.episodes.filter(e => !e.image_url).length
  console.log(`${result.result.episodes.length} obsessions ${LOCAL ? 'kept locally' : 'published'}, ${missing} without a picture`)
}

main().catch(err => { console.error(err); process.exit(1) })
