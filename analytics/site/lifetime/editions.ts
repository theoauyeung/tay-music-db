/**
 * When a lifetime edition is published. Pure.
 *
 * Edition 2027 holds everything up to midnight at the end of 31 December 2027 in the
 * archive timezone, and is published on 1 January 2028. Until the first edition
 * is final, a preliminary one stands in. A final edition is never changed.
 */
import { fromZonedTime } from 'date-fns-tz'
import type { EditionStatus } from './types'

export const FIRST_LIFETIME = 2026
/** The last plays of the year need some hours to arrive. */
const SETTLE_MS = 6 * 3_600_000

/** The first moment that no longer belongs to the edition. */
export const cutoff = (year: number, timezone: string) => fromZonedTime(`${year + 1}-01-01T00:00:00`, timezone)
/** From here on the final edition may be made, on the morning of 1 January. */
export const dueAt = (year: number, timezone: string) => new Date(cutoff(year, timezone).getTime() + SETTLE_MS)

export interface Kept { year: number; status: EditionStatus }

/** The editions to make now, oldest first, so each can be compared with the one before. Empty on every other day. */
export function editionsDue(now: Date, timezone: string, kept: Kept[]): Kept[] {
  const finals = new Set(kept.filter(e => e.status === 'final').map(e => e.year))
  const due: Kept[] = []
  let year = FIRST_LIFETIME
  for (; now >= dueAt(year, timezone); year++) if (!finals.has(year)) due.push({ year, status: 'final' })
  if (year === FIRST_LIFETIME && kept.length === 0) due.push({ year, status: 'preliminary' })
  return due
}

/** One entry per year, newest first; a final edition replaces the preliminary one. */
export function register(kept: Kept[]): Kept[] {
  const years = new Map<number, Kept>()
  for (const e of kept) if (years.get(e.year)?.status !== 'final') years.set(e.year, e)
  return [...years.values()].sort((a, b) => b.year - a.year)
}
