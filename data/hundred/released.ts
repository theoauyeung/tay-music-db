/**
 * The year a song first came out. Albums and catalogues give the date of the edition at hand,
 * such as a remaster or a compilation, so this asks MusicBrainz for every release of the recording and takes the
 * earliest official one. No answer means no year; nothing is guessed.
 */
import { normName } from '@/analytics/site/attribution'
import { albumTitle } from '@/analytics/site/eras/build'
import { recordingTitle } from '@/analytics/site/lifetime/song'
import { searchTitle, type SearchRecording } from '@/data/musicbrainz/history-match'
import { sameArtist, type Song } from './collection'

const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'
export interface Dated extends Omit<SearchRecording, 'releases'> { releases?: Array<{ status?: string; date?: string }> }

const OTHER = /\b(?:instrumental|karaoke|a cappella|acapella|live|remix|demo|acoustic|rehearsal|cover)\b/i
const quote = (s: string) => `"${s.replace(/([\\"])/g, '\\$1')}"`

/** The earliest official release among the recordings that are this song. */
export function firstYear(song: Pick<Song, 'title' | 'artist'>, found: Dated[], thisYear = new Date().getFullYear()): number | null {
  const titles = new Set([recordingTitle(song.title), recordingTitle(searchTitle(song.title))])
  const years = found.filter(r => titles.has(recordingTitle(r.title))
    && sameArtist((r['artist-credit'] ?? []).map(c => c.name).join(', '), song.artist)
    && (OTHER.test(song.title) || !OTHER.test(r.disambiguation ?? '')))
    .flatMap(r => r.releases ?? []).filter(r => r.status === 'Official').map(r => Number(r.date?.slice(0, 4)))
    .filter(y => y >= 1890 && y <= thisYear + 1)
  return years.length ? Math.min(...years) : null
}

export interface DatedAlbum { title: string; 'first-release-date'?: string; 'secondary-types'?: string[]; 'artist-credit'?: Array<{ name: string }> }

/** The year the song's own album first came out: the song is at least that old. Not for compilations and the like. */
export function albumYear(song: Pick<Song, 'artist' | 'album'>, found: DatedAlbum[]): number | null {
  const name = normName(albumTitle(song.album))
  const years = found.filter(a => normName(albumTitle(a.title)) === name && !a['secondary-types']?.length
    && sameArtist((a['artist-credit'] ?? []).map(c => c.name).join(', '), song.artist))
    .map(a => Number(a['first-release-date']?.slice(0, 4))).filter(y => y >= 1890)
  return years.length ? Math.min(...years) : null
}

async function ask<T>(kind: string, query: string): Promise<T> {
  const res = await fetch(`https://musicbrainz.org/ws/2/${kind}?${new URLSearchParams({ query, limit: '100', fmt: 'json' })}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) })
  if (!res.ok) throw new Error(`MusicBrainz answered ${res.status}`)
  return await res.json() as T
}

/** The earlier of the two. Throws when MusicBrainz does not answer, which is not the same as "not known". */
export async function askYear(song: Pick<Song, 'title' | 'artist' | 'album'>): Promise<number | null> {
  const artist = `artist:${quote(song.artist)}`
  const songs = await ask<{ recordings?: Dated[] }>('recording', `recording:${quote(searchTitle(song.title))} AND ${artist} AND status:official`)
  await new Promise(r => setTimeout(r, 1100)) // one request a second
  const albums = await ask<{ 'release-groups'?: DatedAlbum[] }>('release-group', `releasegroup:${quote(albumTitle(song.album))} AND ${artist}`)
  const years = [firstYear(song, songs.recordings ?? []), albumYear(song, albums['release-groups'] ?? [])].filter((y): y is number => y !== null)
  return years.length ? Math.min(...years) : null
}
