import { daysBetween } from '../calendar'

export type Quarter = 1 | 2 | 3 | 4
export const quarterId = (day: string) => `${day.slice(0, 4)}-q${Math.ceil(Number(day.slice(5, 7)) / 3)}`
const NAMES = ['January–March', 'April–June', 'July–September', 'October–December']
const LAST = ['03-31', '06-30', '09-30', '12-31']

export function quarterOf(id: string) {
  const m = /^(\d{4})-q([1-4])$/.exec(id)
  if (!m) return null
  const year = Number(m[1]), quarter = Number(m[2]) as Quarter
  return { id, year, quarter, name: NAMES[quarter - 1], start: `${year}-${String(quarter * 3 - 2).padStart(2, '0')}-01`, end: `${year}-${LAST[quarter - 1]}` }
}
export const nextQuarter = (id: string) => { const q = quarterOf(id)!; return q.quarter === 4 ? `${q.year + 1}-q1` : `${q.year}-q${q.quarter + 1}` }

/** Every quarter from the one holding `first` to the one holding `last`, silent ones included. */
export function quartersBetween(first: string, last: string): string[] {
  const out = [quarterId(first)]
  while (out[out.length - 1] !== quarterId(last)) out.push(nextQuarter(out[out.length - 1]))
  return out
}

/** The first day of regular listening: plays in 3 of the 4 weeks from it. A stray play years earlier opens no archive. */
export function firstSteadyDay(days: string[]): string | null {
  const sorted = [...new Set(days)].sort()
  return sorted.find(d => new Set(sorted.filter(x => x >= d && daysBetween(d, x) < 28).map(x => Math.floor(daysBetween(d, x) / 7))).size >= 3) ?? sorted[0] ?? null
}
