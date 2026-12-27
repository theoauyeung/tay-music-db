/**
 * The release years found so far, in one file beside the published versions. Most come from the
 * albums the archive already knows; MusicBrainz is only asked about the rest, once. They belong to
 * recordings and not to a version, so an earlier version or a changed order needs no new search.
 */
import { readJson, writeJson } from '@/data/database/json-files'
import { normName } from '@/analytics/site/attribution'
import { albumTitle } from '@/analytics/site/eras/build'
import type { Entry } from './collection'
import { askYear } from './released'
import { bucket } from './store'

interface Found { year: number | null; at: string }
type Years = Record<string, Found>
const FILE = 'years.json'
/** A song MusicBrainz did not know is asked about again after a month. */
const AGAIN = 30 * 86_400_000

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any
const read = async (db: DB) => await readJson<Years>(db, bucket(), FILE) ?? {}

export async function readYears(db: DB): Promise<Record<string, number | null>> {
  return Object.fromEntries(Object.entries(await read(db)).map(([k, f]) => [k, f.year]))
}

interface Album { release_group_mbid: string; mb_title: string | null; spotify_release_name: string | null; first_release_date: string; secondary_types: string[] | null; artist_mbid: string | null }

/**
 * The year from the albums the daily job has stored: when an album first came out in any edition,
 * so a remaster keeps its original year. A compilation or a soundtrack can hold older songs, so
 * its date says nothing about them.
 */
export async function storedYears(db: DB, entries: Entry[]): Promise<Record<string, number>> {
  const get = async <T>(query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> => {
    const { data, error } = await query
    if (error) throw new Error(`Reading the album dates failed: ${error.message}`)
    return data ?? []
  }
  if (!entries.length) return {}
  const tracks = [...new Set(entries.flatMap(e => e.spotify_track_id ?? []))]
  const [plays, artists] = await Promise.all([
    tracks.length ? get<{ spotify_track_id: string; release_group_mbid: string }>(db.from('listens').select('spotify_track_id, release_group_mbid').in('spotify_track_id', tracks).not('release_group_mbid', 'is', null).limit(1000)) : [],
    get<{ artist_mbid: string; artist_name: string }>(db.from('artists').select('artist_mbid, artist_name').in('artist_name', [...new Set(entries.map(e => e.artist))])),
  ])
  const columns = 'release_group_mbid, mb_title, spotify_release_name, first_release_date, secondary_types, artist_mbid'
  const albumsBy = (column: string, ids: string[]) => (ids.length ? get<Album>(db.from('albums').select(columns).in(column, ids).not('first_release_date', 'is', null)) : [])
  const albums = (await Promise.all([albumsBy('release_group_mbid', [...new Set(plays.map(p => p.release_group_mbid))]), albumsBy('artist_mbid', artists.map(a => a.artist_mbid))])).flat()

  const plain = (name: string) => normName(albumTitle(name)), out: Record<string, number> = {}
  for (const e of entries) {
    const groups = new Set(plays.filter(p => p.spotify_track_id === e.spotify_track_id).map(p => p.release_group_mbid))
    const by = new Set(artists.filter(a => normName(a.artist_name) === normName(e.artist)).map(a => a.artist_mbid))
    // The name has to agree as well: a play can be matched to another album than the one it came from
    const album = albums.find(a => (groups.has(a.release_group_mbid) || (a.artist_mbid && by.has(a.artist_mbid)))
      && [a.mb_title, a.spotify_release_name].some(n => n && plain(n) === plain(e.album)))
    if (album && !album.secondary_types?.some(t => t === 'Compilation' || t === 'Soundtrack')) out[e.key] = Number(album.first_release_date.slice(0, 4))
  }
  return out
}

/**
 * Find the years that are missing: first in the archive, all at once, then at MusicBrainz, one a
 * second as it asks, until `budget` ms have passed.
 * What is left over is done by the next publication or the daily job.
 */
export async function fillYears(db: DB, entries: Entry[], budget: number, o: { ask?: typeof askYear; pause?: number } = {}): Promise<{ found: number; left: number }> {
  const { ask = askYear, pause = 1100 } = o, start = Date.now(), had = await read(db), fresh: Years = {}
  const todo = entries.filter(e => e.year == null && (!had[e.key] || (had[e.key].year === null && start - Date.parse(had[e.key].at) > AGAIN)))
  const stored = await storedYears(db, todo), at = new Date().toISOString()
  for (const [key, year] of Object.entries(stored)) fresh[key] = { year, at }
  for (const e of todo.filter(e => !(e.key in stored))) {
    if (Date.now() - start > budget) break
    // No answer leaves the song open, so that it is asked about next time
    try { fresh[e.key] = { year: await ask(e), at: new Date().toISOString() } } catch { /* busy */ }
    await new Promise(r => setTimeout(r, pause))
  }
  const found = Object.keys(fresh).length
  // Read again: another run may have added years in the meantime
  if (found) await writeJson(db, bucket(), FILE, { ...await read(db), ...fresh })
  return { found, left: todo.length - found }
}
