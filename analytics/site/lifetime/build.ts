/**
 * One edition of the Lifetime page, worked out from the whole archive. Pure; the job in
 * data/jobs/lifetime.ts feeds it and stores the result.
 *
 * - Only plays that count (30 seconds or more, each once), up to the end of the edition's year.
 * - Songs rank by whole plays. Artists and genres rank by attributed plays: a play is divided
 *   among its artists as everywhere (attribution.ts), and an artist's part among their genres
 *   (eras/taxonomy.ts). Both add up to the number of plays.
 * - Every percentage is of all plays, not of the entries shown.
 */
import { normName, type CreditRow } from '../attribution'
import { localDate } from '../calendar'
import { firstSteadyDay } from '../eras/quarters'
import { FAMILIES, genreWeights, UNCLASSIFIED, type GenreId, type Tag } from '../eras/taxonomy'
import { cutoff } from './editions'
import { recordingTitle } from './song'
import type { EditionStatus, LifetimeArchive, LifetimeArtist, LifetimeEdition, LifetimeGenre, LifetimeSong } from './types'

/** As many as the page can unfold. */
export const SHOWN = 100

export interface LifetimePlay { id: string; listened_at: string; track_name: string; artist_name: string; album_name: string | null; release_group_mbid?: string | null }
/** How the plays themselves name a song: what a cover is looked up by. */
export interface SongSource { title: string; artist: string; album: string | null; group: string | null }

interface Input {
  year: number; status: EditionStatus; timezone: string; now: Date
  plays: LifetimePlay[]; credits: CreditRow[]
  /** Genre tags by normName. */
  tags: (artist: string) => Tag[]
  previous: LifetimeArchive | null
}

/** Adding tenths leaves dust behind; ranks must not depend on it. */
const tidy = (n: number) => Math.round(n * 1e4) / 1e4
const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v)
const commonest = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Some plays name an artist without an ID that other plays have. Where exactly one ID goes by
 * that name, both are the same artist.
 */
export function joinNames(credits: CreditRow[]): CreditRow[] {
  const ids = new Map<string, Set<string>>()
  for (const c of credits) if (c.artist_mbid) ids.set(normName(c.artist_name), (ids.get(normName(c.artist_name)) ?? new Set()).add(c.artist_key))
  return credits.map(c => {
    const known = c.artist_mbid ? null : ids.get(normName(c.artist_name))
    return known?.size === 1 ? { ...c, artist_key: [...known][0] } : c
  })
}

export function buildLifetime({ year, status, timezone, now, plays, credits, tags, previous }: Input): { edition: LifetimeEdition; archive: LifetimeArchive; sources: Map<string, SongSource> } {
  const end = cutoff(year, timezone).getTime()
  const counted = [...new Map(plays.filter(p => Date.parse(p.listened_at) < end).map(p => [p.id, p])).values()]
  if (!counted.length) throw new Error('No plays to build a lifetime edition from')
  const total = counted.length, ids = new Set(counted.map(p => p.id))
  const mine = joinNames(credits.filter(c => c.role !== 'contributor' && ids.has(c.listen_id)))

  // ── Artists and genres ──
  const artists = new Map<string, { plays: number; names: Map<string, number>; main: boolean }>(), lead = new Map<string, string>()
  for (const c of mine) {
    const a = artists.get(c.artist_key) ?? artists.set(c.artist_key, { plays: 0, names: new Map(), main: false }).get(c.artist_key)!
    a.plays += c.share
    add(a.names, c.artist_name, 1)
    if (c.role !== 'primary') continue
    a.main = true
    if (!lead.has(c.listen_id)) lead.set(c.listen_id, c.artist_key)
  }
  const nameOf = (key: string) => commonest(artists.get(key)!.names)!
  const genrePlays = new Map<GenreId, number>()
  for (const [key, a] of artists) {
    const weights = genreWeights(tags(nameOf(key)))
    if (!weights.length) add(genrePlays, UNCLASSIFIED, a.plays)
    for (const g of weights) add(genrePlays, g.family, a.plays * g.weight)
  }

  // ── Songs ──
  interface Song { plays: number; titles: Map<string, number>; credits: Map<string, number>; albums: Map<string, number>; groups: Map<string, string>; lead: string | undefined; artist: string }
  const songs = new Map<string, Song>()
  for (const p of counted) {
    const a = lead.get(p.id), key = `${a ?? `name:${normName(p.artist_name)}`}|${recordingTitle(p.track_name)}`
    const s = songs.get(key) ?? songs.set(key, { plays: 0, titles: new Map(), credits: new Map(), albums: new Map(), groups: new Map(), lead: a, artist: p.artist_name }).get(key)!
    s.plays++
    add(s.titles, p.track_name, 1); add(s.credits, p.artist_name, 1)
    if (p.album_name) { add(s.albums, p.album_name, 1); if (p.release_group_mbid) s.groups.set(p.album_name, p.release_group_mbid) }
  }

  // ── Ranks, and where each stood before ──
  const rank = <T extends { plays: number }>(rows: T[], text: (r: T) => string) =>
    rows.sort((a, b) => b.plays - a.plays || byText(text(a), text(b))).map((r, i) => ({ ...r, rank: i + 1, share: r.plays / total }))
  /** By key; by name when an ID was found or corrected since. */
  const moved = <T extends { key: string; rank: number }>(rows: T[], before: T[] | undefined, name: (r: T) => string) => {
    if (!before) return rows
    const byKey = new Map(before.map(r => [r.key, r.rank])), byName = new Map([...before].reverse().map(r => [name(r), r.rank]))
    const keys = new Set(rows.map(r => r.key)), taken = new Set(before.filter(r => keys.has(r.key)).map(r => r.rank))
    return rows.map(r => {
      const named = byName.get(name(r))
      return { ...r, was: byKey.get(r.key) ?? (named != null && !taken.has(named) ? named : null) }
    })
  }
  const songName = (s: LifetimeSong) => `${normName(s.artist)}|${s.key.slice(s.key.lastIndexOf('|') + 1)}`
  const allArtists: LifetimeArtist[] = moved(rank([...artists].filter(([, a]) => a.plays > 0).map(([key, a]) => ({ key, name: nameOf(key), plays: tidy(a.plays), image: null as string | null })), a => a.name), previous?.artists, a => normName(a.name))
  const allSongs: LifetimeSong[] = moved(rank([...songs].map(([key, s]) => ({ key, title: commonest(s.titles)!, artist: s.lead ? nameOf(s.lead) : s.artist, plays: s.plays, image: null as string | null })), s => `${s.title}|${s.artist}`), previous?.songs, songName)
  const families = rank(FAMILIES.filter(f => genrePlays.has(f.id)).map(f => ({ id: f.id as GenreId, plays: tidy(genrePlays.get(f.id)!) })), g => g.id)
  const before = previous && new Map(previous.genres.map(g => [g.id, g.rank]))
  const genres: LifetimeGenre[] = families.map(g => (before ? { ...g, was: before.get(g.id) ?? null } : g))
  const unknown = tidy(genrePlays.get(UNCLASSIFIED) ?? 0)
  if (unknown > 0) genres.push({ id: UNCLASSIFIED, plays: unknown, share: unknown / total, rank: null })

  const days = counted.map(p => localDate(p.listened_at, timezone)).sort()
  const from = firstSteadyDay(days) ?? days[0], mains = [...artists.values()].filter(a => a.main).length
  return {
    edition: {
      version: 1, year, status, publishedAt: now.toISOString(), timezone,
      from, to: days[days.length - 1], earlier: days.filter(d => d < from).length,
      plays: total, artistCount: mains, guests: artists.size - mains, songCount: songs.size, genreCount: families.length,
      previous: previous?.year ?? null, artists: allArtists.slice(0, SHOWN), songs: allSongs.slice(0, SHOWN), genres,
    },
    archive: { version: 1, year, artists: allArtists, songs: allSongs, genres },
    sources: new Map([...songs].map(([key, s]) => {
      const album = commonest(s.albums)
      return [key, { title: commonest(s.titles)!, artist: commonest(s.credits)!, album, group: (album && s.groups.get(album)) || null }]
    })),
  }
}

/** The figures must add up before anything is published for good. */
export function problems({ edition: e, archive: a }: Pick<ReturnType<typeof buildLifetime>, 'edition' | 'archive'>): string[] {
  const sum = (rows: Array<{ plays: number }>) => rows.reduce((s, r) => s + r.plays, 0), near = (x: number) => Math.abs(x - e.plays) < 1
  return [
    !near(sum(a.artists)) && 'artists do not add up to the plays',
    sum(a.songs) !== e.plays && 'songs do not add up to the plays',
    !near(sum(a.genres)) && 'genres do not add up to the plays',
    e.to > `${e.year}-12-31` && 'plays from after the edition ends',
  ].filter((x): x is string => !!x)
}
