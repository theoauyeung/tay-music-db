/**
 * The race to number one: artists' running totals, day by day.
 *
 * Uses the same credits, minutes and sort order as the rankings, so the last day
 * of the race is the ranking on the page. Totals shown as plays are actual plays;
 * the weighted score only decides the rank (see docs/METHODOLOGY.md).
 */
import { addDays, localDate } from '../calendar'
import { compareArtists, toMinutes, type CreditRow, type RankMetric } from '../rankings'

export interface RaceArtist {
  key: string
  name: string
  /** One figure per day in `days`. A rank of 0 means not heard yet. */
  totals: Record<RankMetric, number[]>
  ranks: Record<RankMetric, number[]>
}

export interface Race {
  days: string[]
  artists: RaceArtist[]
  /** Keys of the artists drawn for each metric, by rank on the last day. */
  field: Record<RankMetric, string[]>
  /** Everyone who ended a day at number one, longest first. */
  leaders: Record<RankMetric, Array<{ name: string; days: number }>>
}

/** Lines that can still be told apart: four hues, ink and stone. */
export const RACE_LINES = 6
/** Places kept for artists who led and have since dropped out of the top. */
const FORMER_LEADERS = 3
/** Days at number one before a former leader earns a line: the first days of January change hands on a play or two. */
const MIN_DAYS_LEADING = 3

const METRICS: RankMetric[] = ['plays', 'minutes']

export function buildRace(
  listens: Array<{ id: string; listened_at: string }>, credits: CreditRow[], msByListen: Map<string, number>,
  timezone: string, firstDay: string, lastDay: string,
): Race | null {
  const days: string[] = []
  for (let d = firstDay; d <= lastDay; d = addDays(d, 1)) days.push(d)
  const dayOf = new Map(listens.map(l => [l.id, localDate(l.listened_at, timezone)]))
  const byDay = new Map<string, CreditRow[]>()
  for (const c of credits) {
    const d = dayOf.get(c.listen_id)
    if (!d || c.role === 'contributor') continue
    const list = byDay.get(d)
    if (list) list.push(c); else byDay.set(d, [c])
  }

  type Running = { key: string; name: string; score: number; ms: number; listens: number }
  /** Walk the year; `each` sees the running totals at the end of every day. */
  const walk = (each: (all: Map<string, Running>, i: number) => void) => {
    const all = new Map<string, Running>()
    days.forEach((d, i) => {
      for (const c of byDay.get(d) ?? []) {
        const a = all.get(c.artist_key) ?? { key: c.artist_key, name: c.artist_name, score: 0, ms: 0, listens: 0 }
        a.listens++
        a.score += c.credit
        a.ms += (msByListen.get(c.listen_id) ?? 0) * c.credit
        all.set(c.artist_key, a)
      }
      each(all, i)
    })
    return all
  }

  const led = { plays: new Map<string, number>(), minutes: new Map<string, number>() }
  const final = walk(all => {
    for (const m of METRICS) {
      const better = compareArtists(m)
      let top: Running | null = null
      for (const a of all.values()) if (!top || better(a, top) < 0) top = a
      if (top) led[m].set(top.key, (led[m].get(top.key) ?? 0) + 1)
    }
  })
  if (final.size < 2) return null

  const field = {} as Race['field'], leaders = {} as Race['leaders']
  for (const m of METRICS) {
    const order = [...final.values()].sort(compareArtists(m)).map(a => a.key)
    const byDaysLed = [...led[m]].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    leaders[m] = byDaysLed.map(([key, n]) => ({ name: final.get(key)!.name, days: n }))
    // Leaders who would miss the cut take the last places from the current top.
    const safe = new Set(order.slice(0, RACE_LINES - FORMER_LEADERS))
    const former = byDaysLed.filter(([key, n]) => n >= MIN_DAYS_LEADING && !safe.has(key)).slice(0, FORMER_LEADERS).map(([key]) => key)
    const chosen = new Set([...safe, ...former])
    for (const key of order) { if (chosen.size >= RACE_LINES) break; chosen.add(key) }
    field[m] = order.filter(key => chosen.has(key))
  }

  const keys = [...new Set([...field.plays, ...field.minutes])]
  const artists: RaceArtist[] = keys.map(key => ({
    key, name: final.get(key)!.name, totals: { plays: [], minutes: [] }, ranks: { plays: [], minutes: [] },
  }))
  walk(all => {
    for (const a of artists) {
      const me = all.get(a.key)
      a.totals.plays.push(me?.listens ?? 0)
      a.totals.minutes.push(toMinutes(me?.ms ?? 0))
      for (const m of METRICS) {
        const better = compareArtists(m)
        let rank = me ? 1 : 0
        if (me) for (const o of all.values()) if (o !== me && better(o, me) < 0) rank++
        a.ranks[m].push(rank)
      }
    }
  })
  return { days, artists, field, leaders }
}
