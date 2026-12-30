import type { ForecastYear, Kind, PastForecast } from '@/analytics/site/observatory/forecast'
import { day } from '@/app/observatory/parts'
import { CONTENDERS, THEME } from '@/app/research/theme'

export const KIND_NAMES = [['artists', 'Artists'], ['songs', 'Songs'], ['albums', 'Albums']] as const
export const unitOf = (k: Kind) => (k === 'songs' ? 'plays' : 'minutes')

export type Leaders = Record<Kind, string[]>
/** The four with the best chance of finishing first at any time in the year. They have the colours. */
export function leadersOf(y: ForecastYear): Leaders {
  const of = (k: Kind) => {
    const best = new Map<string, number>()
    for (const f of y.forecasts) for (const r of f[k]) best.set(r.id, Math.max(best.get(r.id) ?? 0, r.first))
    return [...best].filter(([, p]) => p >= 0.01).sort((a, b) => b[1] - a[1]).slice(0, CONTENDERS.length).map(([id]) => id)
  }
  return { artists: of('artists'), songs: of('songs'), albums: of('albums') }
}
export const colorIn = (leaders: string[], id: string | null | undefined) => CONTENDERS[id ? leaders.indexOf(id) : -1] ?? THEME.faint

/** "47%", and never a rounded 0% or 100% for something still open. */
export function chance(p: number) {
  if (p <= 0) return '0%'
  if (p < 0.005) return '<1%'
  if (p > 0.995 && p < 1) return '>99%'
  return `${Math.round(p * 100)}%`
}
/** Change of a chance in points; null when it is too small to mean anything. */
export function shift(now: number, then: number | undefined) {
  const d = Math.round((now - (then ?? 0)) * 100)
  return d ? `${d > 0 ? '+' : '−'}${Math.abs(d)}` : null
}

export const isEve = (f: Pick<PastForecast, 'as_of'>, year: number) => f.as_of < `${year}-01-01`
export const dateOf = (f: Pick<PastForecast, 'as_of'>, year: number, long = true) =>
  isEve(f, year) ? `Eve of ${year}` : day(f.as_of, { day: 'numeric', month: long ? 'long' : 'short', year: long ? 'numeric' : undefined })
export const daysLeft = (as_of: string, year: number) => Math.round((Date.parse(`${year}-12-31T00:00:00Z`) - Date.parse(`${as_of}T00:00:00Z`)) / 86_400_000)

export function origin(f: PastForecast) {
  return f.how === 'published' ? 'Published at the time' : `Reconstructed on ${day(f.made_on, { day: 'numeric', month: 'long', year: 'numeric' })}, from plays up to that date only`
}

export interface Move { as_of: string; estimate: number; low: number; high: number }
export const movesOf = (y: ForecastYear): Move[] => y.forecasts.map(f => ({ as_of: f.as_of, estimate: f.total.estimate, low: f.total.low, high: f.total.high }))

/** Round steps for an axis that begins at 0: about four of them. */
export function steps(top: number) {
  const size = 10 ** Math.floor(Math.log10(top || 1)), by = [1, 2, 2.5, 5, 10].map(m => m * size / 2).find(b => top / b <= 5)!
  return Array.from({ length: Math.floor(top / by) + 1 }, (_, i) => i * by)
}
