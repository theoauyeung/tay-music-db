/**
 * A few memorable moments, each found in the year's own plays.
 *
 * A moment is left out when the data cannot support it. Two rules matter most:
 * a comeback is measured between two plays of the same year, and an artist is
 * only ever "new to the archive", never a discovery: we know when they first
 * appear here, not when they were first heard.
 */
import { addDays, daysBetween, localDate } from '../calendar'
import type { CreditRow } from '../rankings'
import type { PersonalRecords } from '../types'

export type MilestoneKind = 'biggest-day' | 'streak' | 'first-song' | 'repeat' | 'comeback' | 'new-artist' | 'total'

export interface Milestone {
  kind: MilestoneKind
  /** Local calendar date it happened, or began. */
  date: string
  endDate?: string
  /** Plays, days or the round number reached. */
  value: number
  trackName?: string
  artistName?: string
  /** Days away before a comeback. */
  daysAway?: number
  image: { artistMbid: string | null } | { releaseGroup: string | null }
}

export interface MomentListen {
  id: string
  listened_at: string
  track_name: string
  artist_name: string
  release_group_mbid: string | null
  song_key: string
}

export const MIN_MOMENTS = 4
export const MAX_MOMENTS = 6
const MIN_DAYS_WITH_MUSIC = 7
const MIN_STREAK = 3
const MIN_REPEATS = 3
/** The break that makes a return, as in Back in Rotation. */
const BREAK_DAYS = 30
const RETURN_WINDOW_DAYS = 30
const MIN_RETURN_PLAYS = 5
const MIN_NEW_ARTIST_PLAYS = 5
/** History needed before an artist can be called new, as in New in Rotation. */
export const NEW_ARTIST_AFTER_DAYS = 45
const TOTALS = [500, 1000, 2500, 5000, 10_000, 15_000, 20_000, 25_000, 30_000, 40_000, 50_000]

/** Artists by plays as a main artist, first heard late enough to be called new. `known` were heard before the year. */
export function newArtistCandidates(listens: MomentListen[], credits: CreditRow[], known: Set<string>, timezone: string, trackingStart: string) {
  const at = new Map(listens.map(l => [l.id, l.listened_at]))
  const out = new Map<string, { key: string; name: string; mbid: string | null; first: string; plays: number }>()
  for (const c of credits) {
    const when = at.get(c.listen_id)
    if (!when || c.role === 'contributor' || known.has(c.artist_key)) continue
    const a = out.get(c.artist_key) ?? { key: c.artist_key, name: c.artist_name, mbid: c.artist_mbid, first: when, plays: 0 }
    if (when < a.first) a.first = when
    if (c.role === 'primary') a.plays++
    out.set(c.artist_key, a)
  }
  const from = addDays(trackingStart, NEW_ARTIST_AFTER_DAYS)
  return [...out.values()]
    .map(a => ({ ...a, first: localDate(a.first, timezone) }))
    .filter(a => a.plays >= MIN_NEW_ARTIST_PLAYS && a.first >= from)
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
}

export function findMilestones({ listens, credits, records, newArtist, timezone }: {
  /** The year's counted plays. */
  listens: MomentListen[]
  credits: CreditRow[]
  records: PersonalRecords
  /** The best of newArtistCandidates not found in imported history. */
  newArtist: { name: string; mbid: string | null; first: string; plays: number } | null
  timezone: string
}): Milestone[] {
  const plays = [...listens].sort((a, b) => a.listened_at.localeCompare(b.listened_at) || a.id.localeCompare(b.id))
  if (!plays.length) return []
  const dayOf = new Map(plays.map(l => [l.id, localDate(l.listened_at, timezone)]))
  const daysWithMusic = new Set(dayOf.values()).size

  // Song by day: the most repeated one, and the song behind the biggest day
  const perDay = new Map<string, { day: string; n: number; l: MomentListen }>()
  for (const l of plays) {
    const day = dayOf.get(l.id)!, k = `${day}|${l.song_key}`
    const x = perDay.get(k) ?? { day, n: 0, l }
    x.n++
    perDay.set(k, x)
  }
  const songDays = [...perDay.values()].sort((a, b) => b.n - a.n || a.day.localeCompare(b.day))

  const found: Partial<Record<MilestoneKind, Milestone>> = {}

  const big = records.mostListensInADay
  if (daysWithMusic >= MIN_DAYS_WITH_MUSIC && big.listens > 0) {
    const song = songDays.find(x => x.day === big.date)?.l
    found['biggest-day'] = { kind: 'biggest-day', date: big.date, value: big.listens, trackName: song?.track_name, artistName: song?.artist_name, image: { releaseGroup: song?.release_group_mbid ?? null } }
  }

  const streak = records.longestStreak
  if (streak && streak.days >= MIN_STREAK) {
    const last = [...plays].reverse().find(l => dayOf.get(l.id) === streak.end)
    found.streak = { kind: 'streak', date: streak.start, endDate: streak.end, value: streak.days, image: { releaseGroup: last?.release_group_mbid ?? null } }
  }

  const first = plays[0]
  found['first-song'] = { kind: 'first-song', date: dayOf.get(first.id)!, value: 1, trackName: first.track_name, artistName: first.artist_name, image: { releaseGroup: first.release_group_mbid } }

  const repeat = songDays[0]
  if (repeat.n >= MIN_REPEATS) {
    found.repeat = { kind: 'repeat', date: repeat.day, value: repeat.n, trackName: repeat.l.track_name, artistName: repeat.l.artist_name, image: { releaseGroup: repeat.l.release_group_mbid } }
  }

  // Comeback: the most plays in the month after a break, both sides within the year
  const heard = new Map<string, { name: string; mbid: string | null; days: string[] }>()
  for (const c of credits) {
    const day = dayOf.get(c.listen_id)
    if (!day || c.role !== 'primary') continue
    const a = heard.get(c.artist_key) ?? { name: c.artist_name, mbid: c.artist_mbid, days: [] }
    a.days.push(day)
    heard.set(c.artist_key, a)
  }
  for (const a of heard.values()) {
    a.days.sort()
    for (let i = 1; i < a.days.length; i++) {
      const daysAway = daysBetween(a.days[i - 1], a.days[i])
      if (daysAway < BREAK_DAYS) continue
      const until = addDays(a.days[i], RETURN_WINDOW_DAYS)
      const value = a.days.filter(d => d >= a.days[i] && d < until).length
      const best = found.comeback
      if (value >= MIN_RETURN_PLAYS && (!best || value > best.value || (value === best.value && daysAway > best.daysAway!))) {
        found.comeback = { kind: 'comeback', date: a.days[i], value, daysAway, artistName: a.name, image: { artistMbid: a.mbid } }
      }
    }
  }

  if (newArtist) {
    found['new-artist'] = { kind: 'new-artist', date: newArtist.first, value: newArtist.plays, artistName: newArtist.name, image: { artistMbid: newArtist.mbid } }
  }

  const reached = TOTALS.filter(n => n <= plays.length).at(-1)
  if (reached) {
    const l = plays[reached - 1]
    found.total = { kind: 'total', date: dayOf.get(l.id)!, value: reached, trackName: l.track_name, artistName: l.artist_name, image: { releaseGroup: l.release_group_mbid } }
  }

  // The most telling first when there are more than fit, then in the order they happened
  const priority: MilestoneKind[] = ['biggest-day', 'repeat', 'comeback', 'new-artist', 'total', 'streak', 'first-song']
  const kept = priority.flatMap(k => found[k] ?? []).slice(0, MAX_MOMENTS)
  return kept.length < MIN_MOMENTS ? [] : kept.sort((a, b) => a.date.localeCompare(b.date))
}
