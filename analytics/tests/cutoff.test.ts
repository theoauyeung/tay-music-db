import { describe, expect, it } from 'vitest'
import { loadPeriodPlays, statsFor } from '@/analytics/site/engine'
import { cacheUntilMidnight, getCurrentMonth, getCurrentWeek, upToLastWeek, type Period } from '@/analytics/site/periods'
import { FakeDb } from '@/data/database/memory'

const TZ = 'America/Los_Angeles'

/** How many of these plays fall in the period. */
async function count(period: Period, ...endedAt: string[]) {
  const db = new FakeDb()
  endedAt.forEach((listened_at, i) => db.rows('listens').push({ id: `p${i}`, canonical_key: `p${i}`, listened_at, track_name: `T${i}`, artist_name: 'A', source: 'listenbrainz', duration_ms: 200_000 }))
  const { plays, skipped } = await loadPeriodPlays(db, period)
  return (plays?.listens.length ?? 0) + skipped
}

describe('the cutoff, in Pacific time', () => {
  // [last second of the period, first second of the next], in UTC
  it.each([
    ['a week in winter', getCurrentWeek, '2027-01-13T20:00:00Z', '2027-01-18T07:59:59Z', '2027-01-18T08:00:00Z'],
    ['a week in summer', getCurrentWeek, '2027-07-14T20:00:00Z', '2027-07-19T06:59:59Z', '2027-07-19T07:00:00Z'],
    ['the week the clocks go forward', getCurrentWeek, '2027-03-10T20:00:00Z', '2027-03-15T06:59:59Z', '2027-03-15T07:00:00Z'],
    ['the week the clocks go back', getCurrentWeek, '2027-11-03T20:00:00Z', '2027-11-08T07:59:59Z', '2027-11-08T08:00:00Z'],
    ['December', getCurrentMonth, '2026-12-20T20:00:00Z', '2027-01-01T07:59:59Z', '2027-01-01T08:00:00Z'],
    ['February', getCurrentMonth, '2027-02-10T20:00:00Z', '2027-03-01T07:59:59Z', '2027-03-01T08:00:00Z'],
  ])('ends %s at 11:59:59 pm', async (_, periodAt, during, last, next) => {
    const period = periodAt(TZ, new Date(during))
    expect(await count(period, last)).toBe(1)
    expect(await count(period, next)).toBe(0)
    expect(periodAt(TZ, new Date(last)).start).toEqual(period.start) // still the current one
    expect(periodAt(TZ, new Date(next)).start).toEqual(new Date(next)) // the new one has opened
    expect(await count(periodAt(TZ, new Date(next)), last, next)).toBe(1)
  })
})

describe('the current month', () => {
  const month = (now: string) => upToLastWeek(getCurrentMonth(TZ, new Date(now)), TZ, new Date(now))
  it('gains a week when the week is over', async () => {
    const plays = ['2027-01-03T20:00:00Z', '2027-01-10T20:00:00Z', '2027-01-12T20:00:00Z', '2027-01-31T20:00:00Z']
    expect(month('2027-01-02T20:00:00Z').end).toEqual(month('2027-01-02T20:00:00Z').start) // Saturday: no week has ended
    expect(await count(month('2027-01-02T20:00:00Z'), ...plays)).toBe(0)
    expect(await count(month('2027-01-04T08:00:00Z'), ...plays)).toBe(1) // the first Monday
    expect(await count(month('2027-01-17T20:00:00Z'), ...plays)).toBe(2) // Sunday: the week of the 11th is still going
    expect(await count(month('2027-01-18T08:00:00Z'), ...plays)).toBe(3)
    const january = getCurrentMonth(TZ, new Date('2027-01-15T20:00:00Z'))
    expect(await count(upToLastWeek(january, TZ, new Date('2027-02-01T08:00:00Z')), ...plays)).toBe(4) // whole, though the 1st is a Monday or not
  })
  it('keeps every week in its calendar', async () => {
    const now = new Date('2027-01-13T20:00:00Z'), db = new FakeDb(), period = month(now.toISOString())
    const { calendar } = await statsFor(db, period, await loadPeriodPlays(db, period), { timezone: TZ, topN: 10, now })
    expect(calendar!.buckets.map(b => [b.start.slice(8), b.isCurrent])).toEqual([['01', false], ['04', false], ['11', true], ['18', false], ['25', false]])
  })
})

describe('a stored copy of a page', () => {
  const parts = (now: string) => cacheUntilMidnight(TZ, new Date(now)).match(/\d+/g)!.map(Number)
  it('lasts an hour, and never past midnight', () => {
    expect(parts('2027-01-17T20:00:00Z')).toEqual([3600, 11 * 3600]) // noon
    expect(parts('2027-01-18T07:30:00Z')).toEqual([1800, 0]) // 11:30 pm on Sunday
    expect(parts('2027-01-18T07:59:59.500Z')).toEqual([1, 0])
    expect(parts('2027-01-18T08:00:00Z')).toEqual([3600, 23 * 3600]) // midnight: a whole day ahead
  })
})
