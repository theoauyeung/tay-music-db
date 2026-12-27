/**
 * Finds songs for the hundred: first among the plays in the archive, then in Deezer's
 * catalogue, then in Apple's. Only reads; the listening data is never changed from here.
 */
import { normName } from '@/analytics/site/attribution'
import { coverKey } from '@/analytics/site/eras/build'
import { META_FILE, readFile } from '@/analytics/site/eras/store'
import type { EraMeta } from '@/analytics/site/eras/types'
import { recordingTitle } from '@/analytics/site/lifetime/song'
import { findDeezerAlbum, findDeezerSongCover, isDeezerPlaceholder, scaleDeezerUrl } from '@/data/artwork/deezer'
import { getItunesAlbumArt, scaleItunesUrl } from '@/data/artwork/itunes'
import { sameArtist, sameRecording, type Song } from './collection'
import type { Line } from './parse'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any
interface Play { track_name: string; artist_name: string; album_name: string | null; recording_mbid: string | null; release_group_mbid: string | null; spotify_track_id: string | null }
interface Owned extends Song { rg: string | null; plays: number }

const COLUMNS = 'track_name, artist_name, album_name, recording_mbid, release_group_mbid, spotify_track_id'
const PAGE = 1000, PAGES = 3, SHOWN = 12
const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'

/** Words to look for. A sign inside a word may be any sign or none: "don't" is written with different apostrophes, and typed as "dont". */
export function patterns(query: string): string[] {
  return query.normalize('NFC').split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/[^\p{L}\p{N}]+/gu, '%').replace(/nt$/i, 'n%t'))
    .filter(w => w && !/^(?:feat|ft|featuring)$/i.test(w)).slice(0, 12)
}

/** Plays joined into songs, each with the albums it was played from, the most played first. */
export function groupPlays(plays: Play[]): Owned[][] {
  const songs = new Map<string, Map<string, Owned>>()
  for (const p of plays) {
    if (!p.album_name) continue
    const key = `${normName(p.artist_name)}|${recordingTitle(p.track_name)}`
    const albums = songs.get(key) ?? songs.set(key, new Map()).get(key)!
    const a = albums.get(p.album_name)
    if (a) { a.plays++; a.rg ??= p.release_group_mbid; a.recording_mbid ??= p.recording_mbid; a.spotify_track_id ??= p.spotify_track_id }
    else albums.set(p.album_name, { title: p.track_name, artist: p.artist_name, album: p.album_name, image: null, recording_mbid: p.recording_mbid, spotify_track_id: p.spotify_track_id, source: 'archive', rg: p.release_group_mbid, plays: 1 })
  }
  const total = (s: Owned[]) => s.reduce((n, a) => n + a.plays, 0), byPlays = (all: Owned[][]) => all.sort((a, b) => total(b) - total(a))
  // The same song with its guests written out joins the spelling that was played more
  const out: Owned[][] = []
  for (const albums of byPlays([...songs.values()].map(m => [...m.values()]))) {
    const twin = out.find(o => sameRecording(o[0], albums[0]))
    if (!twin) { out.push(albums); continue }
    for (const a of albums) { const known = twin.find(x => x.album === a.album); if (known) { known.plays += a.plays; known.rg ??= a.rg } else twin.push({ ...a, artist: twin[0].artist }) }
  }
  return byPlays(out.map(s => s.sort((a, b) => b.plays - a.plays)))
}

async function own(db: DB, query: string): Promise<Owned[][]> {
  const words = patterns(query)
  if (!words.length) return []
  const page = async (n: number): Promise<Play[]> => {
    let q = db.from('listens').select(COLUMNS)
    for (const w of words) q = q.or(`track_name.ilike."%${w}%",artist_name.ilike."%${w}%"`)
    const { data, error } = await q.order('listened_at', { ascending: false }).order('id').range(n * PAGE, (n + 1) * PAGE - 1)
    if (error) throw new Error(`Searching the archive failed: ${error.message}`)
    return data ?? []
  }
  const first = await page(0)
  const rest = first.length < PAGE ? [] : await Promise.all(Array.from({ length: PAGES - 1 }, (_, i) => page(i + 1)))
  return groupPlays([first, ...rest].flat())
}

// ─── Catalogues ───────────────────────────────────────────────────────────────

async function deezer(query: string): Promise<Song[]> {
  try {
    const res = await fetch(`https://api.deezer.com/search/track?${new URLSearchParams({ q: query, limit: '15' })}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    const body = (res.ok ? await res.json() : null) as { data?: Array<{ title: string; artist: { name: string }; album: { title: string; cover_xl?: string } }> } | null
    return (body?.data ?? []).map(t => ({
      title: t.title, artist: t.artist.name, album: t.album.title, source: 'deezer' as const, recording_mbid: null, spotify_track_id: null,
      image: t.album.cover_xl && !isDeezerPlaceholder(t.album.cover_xl) ? scaleDeezerUrl(t.album.cover_xl) : null,
    }))
  } catch { return [] }
}
async function itunes(query: string): Promise<Song[]> {
  try {
    const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams({ term: query, entity: 'song', limit: '15' })}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) })
    const body = (res.ok ? await res.json() : null) as { results?: Array<{ trackName?: string; artistName: string; collectionName?: string; artworkUrl100?: string }> } | null
    return (body?.results ?? []).flatMap(t => t.trackName && t.collectionName ? [{
      title: t.trackName, artist: t.artistName, album: t.collectionName, source: 'itunes' as const, recording_mbid: null, spotify_track_id: null,
      image: t.artworkUrl100 ? scaleItunesUrl(t.artworkUrl100) : null,
    }] : [])
  } catch { return [] }
}
const catalogues = async (query: string) => { const found = await deezer(query); return found.length ? found : itunes(query) }

// ─── Covers ───────────────────────────────────────────────────────────────────

let meta: { at: number; file: Promise<EraMeta | null> } | null = null
/** The covers Musical Eras found, kept in memory for an hour. */
function eraCovers(db: DB): Promise<EraMeta | null> {
  if (!meta || Date.now() - meta.at > 3_600_000) meta = { at: Date.now(), file: readFile<EraMeta>(db, META_FILE).catch(() => null) }
  return meta.file
}
const alike = (a: string, b: string) => { const x = normName(a), y = normName(b); return x.startsWith(y) || y.startsWith(x) }

/** Covers searched for before, so that typing on does not ask the catalogues again. */
const looked = new Map<string, Promise<string | null>>()
function lookUp(song: Song): Promise<string | null> {
  const key = `${normName(song.artist)}|${normName(song.album)}`, known = looked.get(key)
  if (known) return known
  if (looked.size > 2000) looked.clear()
  const found = (async () => (await findDeezerAlbum(song.artist, song.album))?.cover ?? (await getItunesAlbumArt(song.artist, song.album))?.artworkUrl ?? findDeezerSongCover(song.artist, song.title))()
  looked.set(key, found)
  found.then(url => { if (!url) looked.delete(key) }, () => looked.delete(key))
  return found
}

/** Covers for songs from the archive: the site's own first, then a search for that very album. */
async function withCovers(db: DB, songs: Owned[]): Promise<Song[]> {
  const ids = [...new Set(songs.flatMap(s => s.rg ?? []))]
  const [eras, { data: records }] = await Promise.all([
    eraCovers(db),
    ids.length ? db.from('albums').select('release_group_mbid, artwork_url, mb_title, spotify_release_name, display_name_override, image_broken').in('release_group_mbid', ids).not('artwork_url', 'is', null) : { data: [] },
  ])
  return Promise.all(songs.map(async ({ rg, plays: _, ...song }) => {
    // A play can be matched to another album than the one it came from; that one's cover would be wrong
    const record = (records ?? []).find((r: Record<string, string>) => r.release_group_mbid === rg && !r.image_broken
      && [r.mb_title, r.spotify_release_name, r.display_name_override].some(n => n && alike(n, song.album)))
    const image = record?.artwork_url ?? eras?.covers[coverKey(song.artist, song.album)] ?? await lookUp(song)
    return { ...song, image: image ?? null }
  }))
}

// ─── Searching ────────────────────────────────────────────────────────────────

const sameAlbum = (a: Song, b: Song) => normName(a.album) === normName(b.album)

/** Songs for a few words of title or artist. When they point at few songs, the other albums they are on come too. */
export async function search(db: DB, query: string): Promise<Song[]> {
  const q = normName(query)
  const [mine, others] = await Promise.all([own(db, query), catalogues(query)])
  const exact = (s: Song) => Number(recordingTitle(s.title) === q || normName(s.artist) === q)
  const songs = mine.sort((a, b) => exact(b[0]) - exact(a[0])), few = songs.length <= 3
  const out: Song[] = await withCovers(db, few ? songs.flatMap(a => a.slice(0, 3)) : songs.slice(0, SHOWN).map(a => a[0]))
  for (const s of others) {
    const twins = out.filter(o => sameRecording(o, s))
    if (few ? !twins.some(o => sameAlbum(o, s)) : !twins.length) out.push(s)
  }
  return out.slice(0, 20)
}

export interface Match { status: 'sure' | 'choose' | 'none'; songs: Song[] }

/** 2: title and artist both agree with the line. 1: only one of them. 0: neither. */
export function agreement(line: Pick<Line, 'text' | 'parts'>, s: Song): number {
  const title = recordingTitle(s.title), first = normName(s.artist)
  const whole = recordingTitle(line.text)
  if (whole === title + first || whole === first + title) return 2
  let best = whole === title ? 1 : 0
  for (const [a, b] of line.parts) for (const [t, artist] of [[a, b], [b, a]]) {
    const right = Number(recordingTitle(t) === title) + Number(sameArtist(artist, s.artist))
    best = Math.max(best, right)
  }
  return best
}

/** One line of a pasted list or playlist. "Sure" needs one recording whose title and artist both agree. */
export async function match(db: DB, line: Line): Promise<Match> {
  if (line.spotify) {
    const { data, error } = await db.from('listens').select(COLUMNS).eq('spotify_track_id', line.spotify).limit(1)
    if (error) throw new Error(`Searching the archive failed: ${error.message}`)
    const [song] = groupPlays(data ?? [])
    if (song) return { status: 'sure', songs: await withCovers(db, song.slice(0, 1)) }
  }
  const words = line.parts.length ? line.parts[0].join(' ') : line.text
  if (!normName(words)) return { status: 'none', songs: [] }
  const mine = (await own(db, words)).map(a => a[0])
  // Other spellings of one recording are one answer
  const good = mine.filter(s => agreement(line, s) === 2).filter((s, i, all) => all.findIndex(o => sameRecording(o, s)) === i)
  if (good.length === 1) return { status: 'sure', songs: (await withCovers(db, good)).map(s => ({ ...s, spotify_track_id: line.spotify ?? s.spotify_track_id })) }
  const others = (await catalogues(words)).filter((s, i, all) => all.findIndex(o => sameRecording(o, s)) === i)
  const fine = others.filter(s => agreement(line, s) === 2)
  if (!good.length && fine.length === 1) return { status: 'sure', songs: [{ ...fine[0], spotify_track_id: line.spotify ?? null }] }
  const kept = await withCovers(db, [...good, ...mine.filter(s => !good.includes(s))].slice(0, 4))
  const songs = [...kept, ...others.filter(s => !kept.some(k => sameRecording(k, s)))]
    .map((s, i) => ({ s, i, fit: agreement(line, s) })).sort((a, b) => b.fit - a.fit || a.i - b.i).slice(0, 6).map(x => x.s)
  return { status: songs.length ? 'choose' : 'none', songs }
}
