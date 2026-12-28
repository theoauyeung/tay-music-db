// The Listening Calendar: a period split into calendar buckets (weeks of a month,
// days of a week, months of a year), each with its own minutes, plays and tops.
//
// Pure functions over the period's complete listens and the same per-listen
// minute estimates as the rest of the dashboard, so bucket totals reconcile with
// the headline figures. Artwork is attached by the engine afterwards.

import extraStarts from '@/analytics/week-starts.json'
import { aggregateArtists, countArtistRoles, rankArtists, rankEntities, type CreditRow } from './rankings'

export type CalendarUnit = 'week' | 'day' | 'month'
export type BucketState = 'active' | 'future' | 'before-tracking'

export interface BucketSpec {
  key: string
  /** Inclusive local calendar dates, YYYY-MM-DD. */
  start: string
  end: string
  /** First day of the week (weeks) or first of the month (months), for navigation. */
  anchor: string
}

export interface CalendarListen {
  id: string
  listened_at: string
  track_name: string
  artist_name: string
  album_name: string | null
  recording_mbid: string | null
  release_group_mbid: string | null
  /** See identity.ts. */
  song_key: string
}

export interface BucketAggregate extends BucketSpec {
  state: BucketState
  isCurrent: boolean
  plays: number
  ms: number
  minutes: number
  uniqueArtists: number
  uniqueTracks: number
  uniqueAlbums: number
  topArtist: { name: string; mbid: string | null; listens: number; ms: number } | null
  topTrack: { name: string; artistName: string; rgMbid: string | null; listens: number; ms: number } | null
  topAlbum: { name: string; artistName: string; rgMbid: string | null; listens: number; ms: number } | null
}

// ─── Calendar-date arithmetic on YYYY-MM-DD strings (no timezone involved) ─────

const toDate = (d: string) => new Date(`${d}T00:00:00Z`)
const fromDate = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => fromDate(new Date(toDate(d).getTime() + n * 86_400_000))
/** 0 = Monday … 6 = Sunday */
export const weekday = (d: string) => (toDate(d).getUTCDay() + 6) % 7
export const mondayOf = (d: string) => addDays(d, -weekday(d))
export const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000)

/**
 * Weeks run from Monday to Sunday, except that one also starts on each day in
 * analytics/week-starts.json, which cuts that calendar week in two: 28–31 December 2026 and
 * 1–3 January 2027. The models keep whole Monday weeks, as they compare weeks of equal length.
 */
export const weekStart = (d: string) => extraStarts.filter(s => s <= d && mondayOf(s) === mondayOf(d)).at(-1) ?? mondayOf(d)
export const weekEnd = (d: string) => {
  const cut = extraStarts.find(s => s > d && mondayOf(s) === mondayOf(d))
  return cut ? addDays(cut, -1) : addDays(mondayOf(d), 6)
}
/** How many weeks the week of `b` comes after the week of `a`. */
export const weeksBetween = (a: string, b: string): number => (a > b ? -weeksBetween(b, a)
  : Math.round(daysBetween(mondayOf(a), mondayOf(b)) / 7) + extraStarts.filter(s => s > a && s <= b).length)

/** The calendar date of an instant in the archive's timezone. */
export function localDate(instant: string | Date, timezone: string): string {
  let format = dateFormats.get(timezone)
  if (!format) dateFormats.set(timezone, format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }))
  return format.format(new Date(instant))
}
/** Making a formatter is slow, and a year asks for tens of thousands of dates. */
const dateFormats = new Map<string, Intl.DateTimeFormat>()

export function bucketSpecs(type: 'month' | 'week' | 'year', firstDay: string, lastDay: string): { unit: CalendarUnit; specs: BucketSpec[] } {
  if (type === 'week') {
    return {
      unit: 'day',
      specs: Array.from({ length: daysBetween(firstDay, lastDay) + 1 }, (_, i) => {
        const d = addDays(firstDay, i)
        return { key: d, start: d, end: d, anchor: d }
      }),
    }
  }
  if (type === 'year') {
    const y = firstDay.slice(0, 4)
    return {
      unit: 'month',
      specs: Array.from({ length: 12 }, (_, m) => {
        const start = `${y}-${String(m + 1).padStart(2, '0')}-01`
        const next = m === 11 ? `${Number(y) + 1}-01-01` : `${y}-${String(m + 2).padStart(2, '0')}-01`
        return { key: start.slice(0, 7), start, end: addDays(next, -1), anchor: start }
      }),
    }
  }
  // Month: its weeks, clipped to the month so straddling weeks only
  // count this month's days.
  const specs: BucketSpec[] = []
  for (let start = firstDay; start <= lastDay; start = addDays(weekEnd(start), 1)) {
    const first = weekStart(start), last = weekEnd(start)
    specs.push({ key: first, start, end: last > lastDay ? lastDay : last, anchor: first })
  }
  return { unit: 'week', specs }
}

/**
 * Round each bucket's milliseconds to whole minutes so that the buckets add up to
 * exactly `Math.round(totalMs / 60000)` (largest-remainder rounding).
 */
export function apportionMinutes(msList: number[]): number[] {
  const total = Math.round(msList.reduce((s, x) => s + x, 0) / 60_000)
  const exact = msList.map(ms => ms / 60_000)
  const floors = exact.map(Math.floor)
  let remaining = total - floors.reduce((s, x) => s + x, 0)
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (remaining <= 0) break
    floors[i]++
    remaining--
  }
  return floors
}

export function buildCalendar(
  specs: BucketSpec[],
  listens: CalendarListen[],
  credits: CreditRow[],
  msByListen: Map<string, number>,
  timezone: string,
  today: string,
  trackingStart: string | null,
): BucketAggregate[] {
  const creditsByListen = new Map<string, CreditRow[]>()
  for (const c of credits) {
    const list = creditsByListen.get(c.listen_id) ?? []
    list.push(c)
    creditsByListen.set(c.listen_id, list)
  }

  const buckets = specs.map(spec => ({ spec, listens: [] as CalendarListen[] }))
  for (const l of listens) {
    const d = localDate(l.listened_at, timezone)
    const b = buckets.find(x => d >= x.spec.start && d <= x.spec.end)
    if (b) b.listens.push(l)
  }

  const out = buckets.map(({ spec, listens: ls }) => {
    const ms = ls.reduce((s, l) => s + (msByListen.get(l.id) ?? 0), 0)
    const bucketCredits = ls.flatMap(l => creditsByListen.get(l.id) ?? [])

    const artist = rankArtists(aggregateArtists(bucketCredits, msByListen), 'plays', 1)[0]

    const tracks = new Map<string, { name: string; artistName: string; rgMbid: string | null; listens: number; ms: number }>()
    const albums = new Map<string, { name: string; artistName: string; rgMbid: string | null; listens: number; ms: number }>()
    for (const l of ls) {
      const lms = msByListen.get(l.id) ?? 0
      const tk = l.song_key
      const t = tracks.get(tk) ?? { name: l.track_name, artistName: l.artist_name, rgMbid: l.release_group_mbid, listens: 0, ms: 0 }
      t.listens++; t.ms += lms; t.rgMbid = t.rgMbid ?? l.release_group_mbid
      tracks.set(tk, t)
      if (l.release_group_mbid || l.album_name) {
        const ak = l.release_group_mbid ?? (l.album_name as string)
        const a = albums.get(ak) ?? { name: l.album_name ?? '', artistName: l.artist_name, rgMbid: l.release_group_mbid, listens: 0, ms: 0 }
        a.listens++; a.ms += lms
        albums.set(ak, a)
      }
    }

    const state: BucketState = spec.start > today ? 'future'
      : trackingStart && spec.end < trackingStart ? 'before-tracking'
      : 'active'

    return {
      ...spec,
      state,
      isCurrent: today >= spec.start && today <= spec.end,
      plays: ls.length,
      ms,
      minutes: 0,
      uniqueArtists: countArtistRoles(bucketCredits).primary,
      uniqueTracks: tracks.size,
      uniqueAlbums: albums.size,
      topArtist: artist ? { name: artist.name, mbid: artist.mbid, listens: artist.listens, ms: artist.ms } : null,
      topTrack: rankEntities([...tracks.values()], 'plays', 1)[0] ?? null,
      topAlbum: rankEntities([...albums.values()], 'plays', 1)[0] ?? null,
    }
  })

  const minutes = apportionMinutes(out.map(b => b.ms))
  out.forEach((b, i) => { b.minutes = minutes[i] })
  return out
}
