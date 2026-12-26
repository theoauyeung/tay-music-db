import type { GenreId } from '../eras/taxonomy'

/** `was`: the rank in the edition before. Null: not in it. Absent: there was no edition before. */
interface Ranked { rank: number; plays: number; share: number; was?: number | null }
/** `plays` are attributed: a play is divided among its artists. */
export interface LifetimeArtist extends Ranked { key: string; name: string; image: string | null }
/** `plays` are whole plays. */
export interface LifetimeSong extends Ranked { key: string; title: string; artist: string; image: string | null }
/** `plays` are attributed. Unclassified listening has no rank. */
export interface LifetimeGenre extends Omit<Ranked, 'rank'> { id: GenreId; rank: number | null }

export type EditionStatus = 'preliminary' | 'final'

/** What the page shows. Everything below the top is in the archive file. */
export interface LifetimeEdition {
  version: 1
  year: number
  status: EditionStatus
  publishedAt: string
  timezone: string
  /** First and last day heard, in the archive timezone. */
  from: string
  to: string
  /** Stray plays from before `from`; they count. */
  earlier: number
  plays: number
  /** Heard as a main artist; `guests` were only ever featured. */
  artistCount: number
  guests: number
  songCount: number
  genreCount: number
  /** The edition the movements compare with. */
  previous: number | null
  artists: LifetimeArtist[]
  songs: LifetimeSong[]
  genres: LifetimeGenre[]
}

/** Every artist and song of an edition, for searching and for comparing the next one. */
export interface LifetimeArchive { version: 1; year: number; artists: LifetimeArtist[]; songs: LifetimeSong[]; genres: LifetimeGenre[] }
