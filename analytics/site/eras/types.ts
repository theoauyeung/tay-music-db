import type { FamilyId, GenreId, Tag } from './taxonomy'

export interface ArtistMeta { mbid?: string | null; tags?: Tag[]; source?: 'artist-tags' | 'album-genre' | null; tried?: boolean; photo?: string | null }
/** Looked-up metadata, kept between runs. Artists by normName; covers by `artist|album`. */
export interface EraMeta { artists: Record<string, ArtistMeta>; covers: Record<string, string | null> }

export interface Figures { plays: number; ms: number }
export interface EraArtist extends Figures { key: string; name: string; share: number; photo: string | null }
export interface EraSong extends Figures { key: string; title: string; artist: string; album: string | null; cover: string | null }
export interface EraAlbum extends Figures { key: string; title: string; artist: string; tracks: number; cover: string | null }
export interface EraGenre { id: GenreId; ms: number; share: number; subs: Array<{ name: string; share: number }>; artists: string[] }

export type ChapterStatus = 'complete' | 'partial' | 'current' | 'empty'
export interface Mover { name: string; before: number; after: number }
export interface Newcomer extends Figures { name: string; share: number }

export interface Change {
  previousId: string
  /** 0–100, Jensen-Shannon divergence of artist and genre shares. Null when either quarter has too little to compare. */
  artistShift: number | null
  genreShift: number | null
  /** 1 = the largest artist shift in the archive. */
  rank: number | null
  ranked: number
  genres: Array<{ id: GenreId; points: number }>
  rising: Mover[]
  falling: Mover[]
  firstTime: Newcomer[]
  returning: Array<Newcomer & { away: number }>
  newShare: number
  newArtists: number
  /** How many equally played artists would be as varied. */
  variety: { before: number; after: number }
  topTen: { before: number; after: number }
}

export interface Chapter {
  id: string            // 2024-q3
  number: number
  year: number
  quarter: 1 | 2 | 3 | 4
  start: string         // calendar days in the archive timezone
  end: string
  /** The days the archive covers in this quarter. */
  from: string
  to: string
  status: ChapterStatus
  title: string
  /** What the title rests on; null when it is only the dates. */
  titleBasis: string | null
  description: string
  ms: number
  plays: number
  /** Share of the time that Spotify measured; the rest is estimated. */
  measured: number
  artistCount: number
  songCount: number
  albumCount: number
  artists: EraArtist[]
  songs: EraSong[]
  albums: EraAlbum[]
  /** The most played record of which at least four songs were heard. */
  definingAlbum: EraAlbum | null
  genres: EraGenre[]
  genreNote: string
  change: Change | null
}

export interface EraArchive {
  version: 1
  generatedAt: string
  timezone: string
  from: string
  to: string
  ms: number
  plays: number
  measured: number
  classified: number
  families: FamilyId[]
  chapters: Chapter[]
}
