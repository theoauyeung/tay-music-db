import { opensOn, outcomeFor, type ForecastYear, type Outcome } from '@/analytics/site/observatory/forecast'
import { readForecastYear, readForecastYears, readOutcome } from '@/analytics/site/observatory/store'
import { thisYear, today } from './clock'
import { leadersOf, type Leaders } from './words'

export interface Season {
  year: ForecastYear; leaders: Leaders; outcome: Outcome | null
  /** A finished year, kept to look back at. */
  past: boolean
  /** The year before it, when that is stored too. */
  previous: number | null
}

/** The new year before its first forecast. `opened`: 1 February is here, and the forecast is only late. */
export interface Waiting { year: number; opened: boolean; previous: number | null }

/** The years with forecasts, newest first. This year is on /observatory/forecast; those before have an address of their own. */
export async function readYears(): Promise<number[]> {
  const years = [...await readForecastYears()].sort((a, b) => b - a)
  const has = await Promise.all(years.map(async y => !!(await readForecastYear(y))?.forecasts.length))
  return years.filter((_, i) => has[i])
}

/** Set from 1 January until this year has a forecast. By the clock, so the page turns even when no job has run. */
export async function readWaiting(): Promise<Waiting | null> {
  const [newest = null] = await readYears(), year = thisYear()
  return newest && newest < year ? { year, opened: today() >= opensOn(year), previous: newest } : null
}

/** One year of forecasts, the newest unless another is asked for. Null when it is not stored. */
export async function readSeason(wanted?: number): Promise<Season | null> {
  const years = await readYears(), at = wanted == null ? 0 : years.indexOf(wanted)
  if (at < 0 || !years.length) return null
  const [year, outcome] = await Promise.all([readForecastYear(years[at]), readOutcome(years[at])])
  return year && { year, leaders: leadersOf(year), outcome: outcome && outcomeFor(outcome, year), past: years[at] < thisYear(), previous: years[at + 1] ?? null }
}

/** The part a page needs to be drawn at first; the browser fetches the rest of the year when it is needed. */
export function opening(s: Season): Season {
  const forecasts = s.year.forecasts.slice(-6), used = new Set(forecasts.flatMap(f => [...f.artists, ...f.songs, ...f.albums]).map(r => r.id))
  const names = Object.fromEntries(Object.entries(s.year.names).map(([k, all]) => [k, Object.fromEntries(Object.entries(all).filter(([id]) => used.has(id) || s.leaders[k as 'artists'].includes(id)))])) as ForecastYear['names']
  return { ...s, year: { ...s.year, names, forecasts } }
}
