import type { ForecastSnapshot } from './schemas'

/** Every month-end forecast ever published. Kept apart from the result, which is replaced each week. */
export const SNAPSHOTS_FILE = 'forecast_snapshots.json'

const monthEnd = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).getUTCDate() === 1

/**
 * The model works out every month-end again on each run. One that was published before stays
 * as it was, so a later change to the model or the data cannot make an old forecast look better.
 */
export function keepSnapshots(saved: ForecastSnapshot[], fresh: ForecastSnapshot[]): { saved: ForecastSnapshot[]; shown: ForecastSnapshot[] } {
  const first = new Map(saved.map(s => [s.as_of, s]))
  const shown = fresh.map(s => first.get(s.as_of) ?? s)
  for (const s of fresh) if (monthEnd(s.as_of) && !first.has(s.as_of)) first.set(s.as_of, s)
  return { saved: [...first.values()].sort((a, b) => (a.as_of < b.as_of ? -1 : 1)), shown }
}
