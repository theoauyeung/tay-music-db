/**
 * The life of an annual edition. Pure and safe in the browser.
 *
 * Each edition covers one calendar year in the archive timezone. It opens on
 * 1 February, once a full month has been heard, grows by a month on the 1st, and is
 * complete from 1 January of the next year. During January the previous edition
 * stays the one on show. December 2026 was before the first edition: it has its
 * weekly and monthly pages, and no annual one.
 */
import { localDate } from '../calendar'

export const FIRST_EDITION = 2027
export type EditionStage = 'locked' | 'open' | 'complete'

export interface Edition {
  year: number
  stage: EditionStage
  /** Today, YYYY-MM-DD in the archive timezone. */
  today: string
  /** Calendar months of the year that are over: 0–12. */
  monthsComplete: number
}

export function editionAt(year: number, now: Date, timezone: string): Edition {
  const today = localDate(now, timezone)
  const thisYear = Number(today.slice(0, 4))
  const monthsComplete = thisYear > year ? 12 : thisYear < year ? 0 : Number(today.slice(5, 7)) - 1
  return { year, today, monthsComplete, stage: monthsComplete === 12 ? 'complete' : monthsComplete >= 1 ? 'open' : 'locked' }
}

export const isEditionOpen = (year: number, now: Date, timezone: string) => editionAt(year, now, timezone).stage !== 'locked'

/** The newest year with a page: this year, or the first edition's teaser before then. */
export const newestEdition = (now: Date, timezone: string) => Math.max(FIRST_EDITION, Number(localDate(now, timezone).slice(0, 4)))

/** What /yearly shows: the newest open edition, or the first edition's teaser. */
export function defaultEdition(now: Date, timezone: string): number {
  const newest = newestEdition(now, timezone)
  return isEditionOpen(newest, now, timezone) ? newest : Math.max(FIRST_EDITION, newest - 1)
}

const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth']
export const editionName = (year: number) => {
  const word = ORDINALS[year - FIRST_EDITION]
  return word ? `The ${word} Annual Edition` : `The ${year} Annual Edition`
}

// ─── Months ──────────────────────────────────────────────────────────────────

/**
 * complete / current: tracked, so nothing played means zero minutes.
 * future: still to come. untracked: over before the archive began.
 * no-data: begun, but no sync has reached it yet, so nothing is known.
 */
export type MonthStatus = 'complete' | 'current' | 'future' | 'untracked' | 'no-data'

export function monthStatus(
  month: { start: string; end: string; plays: number },
  { today, trackingStart, syncedThrough }: { today: string; trackingStart: string; syncedThrough: string },
): { status: MonthStatus; partial: boolean } {
  if (month.start > today) return { status: 'future', partial: false }
  if (month.end < trackingStart && month.plays === 0) return { status: 'untracked', partial: false }
  if (month.start > syncedThrough && month.plays === 0) return { status: 'no-data', partial: false }
  const over = month.end < today
  // The day of the last sync is itself only partly covered.
  const partial = trackingStart > month.start || (over && syncedThrough <= month.end)
  return { status: over ? 'complete' : 'current', partial }
}

/** Two finished months are the least that makes a race, or a comparison. */
export const MONTHS_FOR_RACE = 2
