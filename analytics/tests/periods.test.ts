import { describe, it, expect } from 'vitest'
import { getCurrentMonth, getCurrentWeek, getCurrentYear, navigatePeriod, isYearlyComingSoon } from '@/analytics/site/periods'

const TZ = 'America/Los_Angeles'

describe('getCurrentMonth', () => {
  it('returns correct UTC bounds for a mid-month reference date', () => {
    // 2027-03-15 noon LA = 2027-03-15 20:00 UTC
    const ref = new Date('2027-03-15T20:00:00Z')
    const p = getCurrentMonth(TZ, ref)
    // LA March 1 00:00 → UTC Mar 1 08:00
    expect(p.start.toISOString()).toBe('2027-03-01T08:00:00.000Z')
    expect(p.type).toBe('month')
    // isPartial depends on whether end > new Date() — not asserted here
  })

  it('marks December 2026 as partial (tracking starts Dec 14)', () => {
    const ref = new Date('2026-12-20T20:00:00Z')
    const p = getCurrentMonth(TZ, ref)
    expect(p.isPartial).toBe(true)
    expect(p.trackingStartDate).not.toBeNull()
  })
})

describe('getCurrentWeek', () => {
  it('week starts on Monday', () => {
    // 2027-01-13 is a Wednesday in UTC
    const ref = new Date('2027-01-13T12:00:00Z')
    const p = getCurrentWeek(TZ, ref)
    // The Monday of this week should be Jan 11
    const startInLA = new Date(p.start.getTime())
    // Convert to LA time by checking day-of-week in UTC (PST = UTC-8)
    const startLA = new Date(p.start.getTime() - 8 * 3600 * 1000)
    expect(startLA.getUTCDay()).toBe(1) // Monday
  })

  it('navigating prev returns previous week', () => {
    const ref = new Date('2027-01-20T12:00:00Z')
    const current = getCurrentWeek(TZ, ref)
    const prev = navigatePeriod(current, 'prev', TZ)
    expect(prev.start.getTime()).toBeLessThan(current.start.getTime())
    // Gap should be exactly 7 days
    const diffMs = current.start.getTime() - prev.start.getTime()
    expect(diffMs).toBe(7 * 24 * 60 * 60 * 1000)
  })
})

describe('getCurrentYear', () => {
  it('returns year 2027 when in 2027', () => {
    const ref = new Date('2027-06-01T12:00:00Z')
    const p = getCurrentYear(TZ, ref)
    expect(p.label).toBe('2027')
  })

  it('uses the year of the archive timezone', () => {
    const ref = new Date('2026-12-20T12:00:00Z')
    const p = getCurrentYear(TZ, ref)
    // In LA, this is still 2026, so year should be 2026
    expect(p.label).toBe('2026')
  })
})

describe('navigatePeriod months', () => {
  it('prev month from Jan 2027 is Dec 2026', () => {
    const ref = new Date('2027-01-15T12:00:00Z')
    const jan = getCurrentMonth(TZ, ref)
    const dec = navigatePeriod(jan, 'prev', TZ)
    expect(dec.label).toContain('December 2026')
  })

  it('next month from Dec 2026 is Jan 2027', () => {
    const ref = new Date('2026-12-20T12:00:00Z')
    const dec = getCurrentMonth(TZ, ref)
    const jan = navigatePeriod(dec, 'next', TZ)
    expect(jan.label).toContain('January 2027')
  })
})

describe('isYearlyComingSoon', () => {
  it('returns true in 2026', () => {
    expect(isYearlyComingSoon(TZ, new Date('2026-12-31T23:59:00Z'))).toBe(true)
  })

  it('returns true through January 2027, and false from midnight Pacific on 1 February', () => {
    expect(isYearlyComingSoon(TZ, new Date('2027-01-15T12:00:00Z'))).toBe(true)
    expect(isYearlyComingSoon(TZ, new Date('2027-02-01T07:59:59Z'))).toBe(true)
    expect(isYearlyComingSoon(TZ, new Date('2027-02-01T08:00:00Z'))).toBe(false)
  })
})

describe('DST boundary (America/Chicago)', () => {
  it('monthly start is in CST offset for March in Chicago', () => {
    // Spring forward in 2027: March 14 02:00 CST → 03:00 CDT
    const ref = new Date('2027-03-20T12:00:00Z')
    const p = getCurrentMonth('America/Chicago', ref)
    // Start: March 1 00:00 CST = UTC+6 offset → 2027-03-01T06:00:00Z
    expect(p.start.toISOString()).toBe('2027-03-01T06:00:00.000Z')
    // End: endOfMonth returns March 31 23:59:59.999 CDT (UTC-5) → 2027-04-01T04:59:59.999Z
    expect(p.end.getUTCMonth()).toBe(3) // April (0-indexed)
    expect(p.end.getUTCDate()).toBe(1)
  })
})
