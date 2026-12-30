/**
 * From the sessions of analytics/models/observatory/listening_states/listening_states.py to what the page needs beside the model:
 * the genres of each archetype, and files small enough to look up one session.
 */
import { normName } from '@/analytics/site/attribution'
import type { EraMeta } from '@/analytics/site/eras/types'
import { genreWeights } from '@/analytics/site/eras/taxonomy'
import type { GenreShares, PeriodGenres } from './schemas'

/** A session as the model hands it over. */
export interface DraftSession {
  id: string            // day it began, and its number on that day
  start: string         // local time, 2026-05-03T21:04
  span: number          // minutes from the first play to the end of the last
  week: string
  shares: number[]
  z: number[]
  /** Near enough to a mixture of the archetypes. */
  fits: boolean
  /** Share of the plays that continue an album. */
  album: number
  /** Play times come from Spotify's own history; otherwise they are estimated. */
  measured: boolean
  tracks: Array<{ at: string; title: string; artist: string; lead: string; album: string | null; minutes: number; credits: Array<[string, number]> }>
}

/** All the public site says about the time of day. The exact times of sessions and plays stay out of its files. */
export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night'
export function dayPart(start: string): DayPart {
  const hour = Number(start.slice(11, 13))
  return hour < 5 || hour >= 22 ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
}

/** One line in the explorer. `artists` are places in the list of the year. */
export interface SessionRow { id: string; part: DayPart; span: number; plays: number; artists: number[]; shares: number[]; album: number }
export interface SessionYear { year: string; artists: string[]; sessions: SessionRow[] }
export interface SessionTrack { title: string; artist: string; album: string | null; minutes: number; image_url: string | null }
export interface SessionDetail extends Omit<DraftSession, 'week' | 'tracks' | 'start'> { part: DayPart; artists: number; tracks: SessionTrack[] }
export interface SessionMonth { month: string; sessions: SessionDetail[] }

export const yearFile = (year: string) => `sessions/${year}.json`
export const monthFile = (month: string) => `sessions/${month}.json`

const grouped = <T,>(all: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>()
  for (const x of all) (m.get(key(x)) ?? m.set(key(x), []).get(key(x))!).push(x)
  return m
}
const yearOf = (x: DraftSession) => x.start.slice(0, 4)

export function sessionYears(all: DraftSession[]): SessionYear[] {
  return [...grouped(all, yearOf)].map(([year, sessions]) => {
    const place = new Map<string, number>()
    const at = (name: string) => place.get(name) ?? place.set(name, place.size).get(name)!
    const rows = sessions.map(x => ({ id: x.id, part: dayPart(x.start), span: x.span, plays: x.tracks.length, artists: [...new Set(x.tracks.map(t => at(t.lead)))], shares: x.shares, album: x.album }))
    return { year, artists: [...place.keys()], sessions: rows }
  })
}

export function sessionMonths(all: DraftSession[], cover: (artist: string, album: string) => string | null): SessionMonth[] {
  return [...grouped(all, x => x.start.slice(0, 7))].map(([month, sessions]) => ({
    month,
    sessions: sessions.map(({ week: _, start, tracks, ...x }) => ({
      ...x, part: dayPart(start), artists: new Set(tracks.map(t => t.lead)).size,
      tracks: tracks.map(({ title, artist, album, minutes }) => ({ title, artist, album, minutes, image_url: album ? cover(artist, album) : null })),
    })),
  }))
}

// ─── Genres ──────────────────────────────────────────────────────────────────

/** Minutes per genre and archetype. A session gives every archetype its share of the minutes. */
type Table = Map<string, number[]>
const ARCHETYPES = [0, 1, 2, 3]

function table(sessions: DraftSession[], meta: Pick<EraMeta, 'artists'> | null) {
  const genres: Table = new Map(), known = new Map<string, ReturnType<typeof genreWeights>>()
  let all = 0, classified = 0
  const give = (t: Table, key: string, minutes: number, shares: number[]) => {
    const row = t.get(key) ?? t.set(key, [0, 0, 0, 0]).get(key)!
    for (const j of ARCHETYPES) row[j] += minutes * shares[j]
  }
  for (const x of sessions) for (const t of x.tracks) for (const [name, part] of t.credits) {
    const minutes = t.minutes * part, key = normName(name)
    const g = known.get(key) ?? known.set(key, genreWeights(meta?.artists[key]?.tags ?? [])).get(key)!
    all += minutes
    if (g.length) classified += minutes
    for (const { family, weight } of g) give(genres, family, minutes * weight, x.shares)
  }
  return { genres, classified: all ? classified / all : 0 }
}

const columnSums = (t: Table) => [...t.values()].reduce((s, row) => s.map((v, j) => v + row[j]), [0, 0, 0, 0])
const total = (v: number[]) => v.reduce((a, b) => a + b, 0)
const round = (v: number) => Math.round(v * 1e4) / 1e4

export function genresOf(id: string, sessions: DraftSession[], meta: Pick<EraMeta, 'artists'> | null): PeriodGenres {
  const { genres, classified } = table(sessions, meta), sums = columnSums(genres), all = total(sums)
  const shares = (of: (row: number[]) => number, sum: number): GenreShares => Object.fromEntries([...genres].map(([g, row]) => [g, round(of(row) / (sum || 1))]))
  return { id, classified: round(classified), usual: shares(total, all), archetypes: ARCHETYPES.map(j => shares(row => row[j], sums[j])) }
}

export function genrePeriods(all: DraftSession[], meta: Pick<EraMeta, 'artists'> | null): PeriodGenres[] {
  return [genresOf('all', all, meta), ...[...grouped(all, yearOf)].map(([year, x]) => genresOf(year, x, meta))]
}
