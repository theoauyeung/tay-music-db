import { addDays, startOfDay, startOfYear, endOfYear, startOfMonth, endOfMonth, addYears, addMonths, subYears, subMonths } from 'date-fns'
import { toZonedTime, fromZonedTime } from 'date-fns-tz'
import { localDate, weekEnd, weekStart } from './calendar'
import { FIRST_EDITION, isEditionOpen } from './annual/edition'

export type PeriodType = 'year' | 'month' | 'week' | 'range'

export interface Period {
  type: PeriodType
  start: Date   // UTC
  end: Date     // UTC
  label: string
  isPartial: boolean
  trackingStartDate: Date | null
  /** The last moment the calendar shows, when the figures stop before it. */
  calendarEnd?: Date
}

/** Tracking began at midnight on Monday 14 Dec 2026 in the archive timezone (America/Los_Angeles, UTC−8). */
export const TRACKING_START = new Date('2026-12-14T08:00:00Z')
/** The same moment as a UNIX timestamp, for the ListenBrainz jobs. */
export const TRACKING_START_TS = TRACKING_START.getTime() / 1000

function toUTC(zonedDate: Date, timezone: string): Date {
  return fromZonedTime(zonedDate, timezone)
}

function inZone(utcDate: Date, timezone: string): Date {
  return toZonedTime(utcDate, timezone)
}

export function getCurrentYear(timezone: string, referenceDate = new Date()): Period {
  const zoned = inZone(referenceDate, timezone)
  const zonedStart = startOfYear(zoned)
  const zonedEnd = endOfYear(zoned)
  const start = toUTC(zonedStart, timezone)
  const end = toUTC(zonedEnd, timezone)

  return {
    type: 'year',
    start,
    end,
    label: String(zonedStart.getFullYear()),
    isPartial: start < TRACKING_START || end > new Date(),
    trackingStartDate: start < TRACKING_START ? TRACKING_START : null,
  }
}

export function getCurrentMonth(timezone: string, referenceDate = new Date()): Period {
  const zoned = inZone(referenceDate, timezone)
  const zonedStart = startOfMonth(zoned)
  const zonedEnd = endOfMonth(zoned)
  const start = toUTC(zonedStart, timezone)
  const end = toUTC(zonedEnd, timezone)

  return {
    type: 'month',
    start,
    end,
    label: zonedStart.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: timezone }),
    isPartial: start < TRACKING_START || end > new Date(),
    trackingStartDate: start < TRACKING_START ? TRACKING_START : null,
  }
}

export function getCurrentWeek(timezone: string, referenceDate = new Date()): Period {
  const day = localDate(referenceDate, timezone)
  const start = fromZonedTime(`${weekStart(day)}T00:00:00.000`, timezone)
  const end = fromZonedTime(`${weekEnd(day)}T23:59:59.999`, timezone)

  return {
    type: 'week',
    start,
    end,
    label: `Week of ${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: timezone })}`,
    isPartial: start < TRACKING_START || end > new Date(),
    trackingStartDate: start < TRACKING_START ? TRACKING_START : null,
  }
}

/**
 * The current month as its page shows it: up to the last finished week, so a week
 * joins on the day after it. Before the first one ends there is nothing yet, and
 * `end` equals `start`. The month's own last day closes it, whatever weekday that is.
 */
export function upToLastWeek(month: Period, timezone: string, now = new Date()): Period {
  if (month.type !== 'month' || month.start > now || month.end < now) return month
  const thisWeek = getCurrentWeek(timezone, now).start
  return { ...month, end: thisWeek > month.start ? new Date(thisWeek.getTime() - 1) : month.start, calendarEnd: month.end }
}

export function navigatePeriod(period: Period, direction: 'prev' | 'next', timezone: string): Period {
  const delta = direction === 'next' ? 1 : -1
  let ref: Date

  switch (period.type) {
    case 'year':
      ref = direction === 'next'
        ? addYears(period.start, 1)
        : subYears(period.start, 1)
      return getCurrentYear(timezone, ref)
    case 'month':
      ref = direction === 'next'
        ? addMonths(period.start, delta)
        : subMonths(period.start, Math.abs(delta))
      return getCurrentMonth(timezone, ref)
    case 'week':
      // The moment after or before this week, as weeks can be shorter than seven days
      ref = new Date(direction === 'next' ? period.end.getTime() + 1 : period.start.getTime() - 1)
      return getCurrentWeek(timezone, ref)
    default:
      return period
  }
}

/** True until the first annual edition opens (see annual/edition.ts). */
export function isYearlyComingSoon(timezone: string, referenceDate = new Date()): boolean {
  return !isEditionOpen(FIRST_EDITION, referenceDate, timezone)
}

/**
 * How long a period page may be reused: an hour, then up to a day while a fresh
 * one is made, but never past midnight in the archive timezone. Weeks and months
 * end at midnight, so a copy from Sunday must not be shown as the current week on Monday.
 */
export function cacheUntilMidnight(timezone: string, now = new Date()): string {
  const midnight = toUTC(startOfDay(addDays(inZone(now, timezone), 1)), timezone)
  const left = Math.max(1, Math.floor((midnight.getTime() - now.getTime()) / 1000))
  const fresh = Math.min(3600, left)
  return `s-maxage=${fresh}, stale-while-revalidate=${Math.min(86400, left - fresh)}`
}
