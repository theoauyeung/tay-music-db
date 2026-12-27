/**
 * The definitive hundred: songs ranked by hand, apart from everything the listening data says.
 * This file holds the rules of the list. It runs in the browser and on the server, and the
 * server applies it again to whatever the editor sends.
 */
import { normName } from '@/analytics/site/attribution'
import { recordingTitle } from '@/analytics/site/lifetime/song'
import { isOptimizableImageUrl } from '@/data/artwork/hosts'

export const MOST = 100
export const LONGEST_NOTE = 1500

/** A song as it was found, in the archive or in a catalogue. */
export interface Song {
  title: string
  artist: string
  album: string
  image: string | null
  recording_mbid: string | null
  spotify_track_id: string | null
  source: 'archive' | 'deezer' | 'itunes'
}
export interface Entry extends Song {
  /** Stays with the entry through every version. */
  id: string
  rank: number
  /** Which recording it is, whatever the spelling: lead artist and title. */
  key: string
  note: string | null
  /** The year of the first release, set by hand where the one found is wrong. Usually empty. */
  year?: number | null
  /** When the song, its cover, its year or its note last changed. Moving up or down does not count. */
  updated_at: string
}
export interface Collection { version: number; published_at: string; entries: Entry[] }

/** What the editor works on; rank, key and time are filled in when publishing. */
export type Draft = Pick<Entry, keyof Song | 'id' | 'note' | 'year'>

const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).map(normName).filter(Boolean)
/** "Drake" and "Drake, Rihanna": the shorter credit is the start of the longer one. */
export function sameArtist(a: string, b: string): boolean {
  const x = words(a), y = words(b)
  if (!x.length || !y.length) return normName(a) === normName(b)
  return x.slice(0, y.length).join(' ') === y.slice(0, x.length).join(' ')
}
export const recordingKey = (s: Pick<Song, 'artist' | 'title'>) => `${normName(s.artist)}|${recordingTitle(s.title)}`

/** One recording, also as a remaster, on another album or with other spelling. Live versions and remixes are others. */
export function sameRecording(a: Song | Draft, b: Song | Draft): boolean {
  if (a.spotify_track_id && a.spotify_track_id === b.spotify_track_id) return true
  return recordingTitle(a.title) === recordingTitle(b.title) && sameArtist(a.artist, b.artist)
}

export const toDraft = ({ id, title, artist, album, image, recording_mbid, spotify_track_id, source, note, year }: Entry): Draft =>
  ({ id, title, artist, album, image, recording_mbid, spotify_track_id, source, note, year: year ?? null })

const content = (d: Draft) => JSON.stringify([d.title, d.artist, d.album, d.image, d.recording_mbid, d.spotify_track_id, d.note, d.year ?? null])

/** The first sound recordings are from 1860; next year is allowed for songs announced already. */
export const isYear = (y: unknown): y is number => Number.isInteger(y) && (y as number) >= 1860 && (y as number) <= new Date().getFullYear() + 1

export class Refused extends Error {}
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** Turn what the editor sent into entries, trusting none of it. The order of the list is the ranking. */
export function toEntries(input: unknown, before: Entry[], now: string): Entry[] {
  if (!Array.isArray(input)) throw new Refused('The list is missing.')
  if (input.length > MOST) throw new Refused(`The list holds ${MOST} songs at most.`)
  const was = new Map(before.map(e => [e.id, e])), done: Entry[] = []
  for (const [i, raw] of input.entries()) {
    const r = (raw ?? {}) as Record<string, unknown>
    const text = (field: string, most: number) => {
      const v = r[field]
      if (typeof v !== 'string' || !v.trim() || v.length > most) throw new Refused(`Song ${i + 1} has no usable ${field}.`)
      return v.trim()
    }
    const id = text('id', 36)
    if (!UUID.test(id)) throw new Refused(`Song ${i + 1} has no usable id.`)
    if (done.some(e => e.id === id)) throw new Refused(`Song ${i + 1} is in the list twice.`)
    if (r.image != null && (typeof r.image !== 'string' || r.image.length > 1000 || !isOptimizableImageUrl(r.image))) throw new Refused(`The cover of song ${i + 1} is not from a known source.`)
    if (r.note != null && (typeof r.note !== 'string' || r.note.length > LONGEST_NOTE)) throw new Refused(`The note of song ${i + 1} is longer than ${LONGEST_NOTE} characters.`)
    if (r.year != null && !isYear(r.year)) throw new Refused(`The release year of song ${i + 1} is not possible.`)
    const draft: Draft = {
      id, title: text('title', 400), artist: text('artist', 400), album: text('album', 400),
      image: (r.image as string | null) ?? null,
      recording_mbid: typeof r.recording_mbid === 'string' && UUID.test(r.recording_mbid) ? r.recording_mbid : null,
      spotify_track_id: typeof r.spotify_track_id === 'string' && /^[A-Za-z0-9]{22}$/.test(r.spotify_track_id) ? r.spotify_track_id : null,
      source: r.source === 'deezer' || r.source === 'itunes' ? r.source : 'archive',
      note: (r.note as string | null)?.trim() || null,
      year: (r.year as number | null) ?? null,
    }
    const twin = done.find(e => sameRecording(e, draft))
    if (twin) throw new Refused(`“${draft.title}” by ${draft.artist} is in the list twice, at ${twin.rank} and ${i + 1}.`)
    const old = was.get(id)
    done.push({ ...draft, rank: i + 1, key: recordingKey(draft), updated_at: old && content(old) === content(draft) ? old.updated_at : now })
  }
  return done
}
