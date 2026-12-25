import { describe, expect, it } from 'vitest'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { localDate } from '@/analytics/site/calendar'
import { loadPeriodPlays, statsFor } from '@/analytics/site/engine'
import { getCurrentMonth } from '@/analytics/site/periods'
import { MOCK_TIMEZONE as TZ, mockDb, STAGES } from '@/app/yearly/preview/mock'

describe('annual aggregation', () => {
  const { now } = STAGES.december
  it('reads a year far past the 1,000-row cap, and nothing from December 2026', async () => {
    const db = mockDb(now, { from: '2026-12-14' })
    const all = db.rows('listens')
    const inYear = all.filter(l => localDate(l.listened_at, TZ).startsWith('2027')).length
    const e = await loadAnnualEdition(db, 2027, TZ, now)
    expect(inYear).toBeGreaterThan(5000)
    expect(all.length).toBeGreaterThan(inYear)
    expect(e.stats.overview.totalListens + e.stats.overview.skippedListens).toBe(inYear)
  }, 60_000)

  it('agrees with each monthly page on plays, and links to the right one', async () => {
    const at = STAGES.july.now
    const db = mockDb(at)
    const e = await loadAnnualEdition(db, 2027, TZ, at)
    for (const i of [0, 3, 5]) {
      const period = getCurrentMonth(TZ, new Date(Date.UTC(2027, i, 10)))
      const month = await statsFor(db, period, await loadPeriodPlays(db, period), { timezone: TZ, topN: 10, includeComparison: false, now: at })
      expect(month.overview.totalListens).toBe(e.months[i].plays)
      expect(Math.abs(month.overview.estimatedMinutes! - e.months[i].minutes)).toBeLessThanOrEqual(1)
      expect(month.overview.uniqueAlbums).toBe(e.months[i].uniqueAlbums)
      expect(e.months[i].link!.period).toBe('monthly')
      expect(e.months[i].link!.offset + 0).toBe(i - 6)
    }
  }, 60_000)

  it('leaves the month in progress out until it is over', async () => {
    const figures = async (iso: string) => {
      const now = new Date(iso), e = await loadAnnualEdition(mockDb(now), 2027, TZ, now)
      return { through: e.through, plays: e.stats.overview.totalListens, perDay: e.stats.overview.avgDailyMinutes, march: e.months[2].plays, top: e.stats.topArtists.map(a => [a.name, a.listens]) }
    }
    const [early, late, over] = await Promise.all(['2027-03-02T20:00:00Z', '2027-03-31T20:00:00Z', '2027-04-01T20:00:00Z'].map(figures))
    expect(early).toEqual(late)
    expect(early).toMatchObject({ through: '2027-02-28', march: 0 })
    expect(over.through).toBe('2027-03-31')
    expect(over.plays).toBe(early.plays + over.march)
    expect(over.march).toBeGreaterThan(0)
  }, 60_000)

  it('takes in late plays and corrected albums of a finished year', async () => {
    const db = mockDb(new Date('2027-03-10T20:00:00Z'))
    db.rows('sync_log')[0].completed_at = '2028-03-01T12:00:00Z'
    const later = new Date('2028-03-01T20:00:00Z')
    const before = await loadAnnualEdition(db, 2027, TZ, later)
    const sample = db.rows('listens')[100]
    db.rows('listens').push({ ...sample, id: 'late', canonical_key: 'late', listened_at: '2028-01-01T07:30:00.000Z' }) // 23:30 on 31 December in Los Angeles
    db.rows('albums').find(a => a.release_group_mbid === sample.release_group_mbid)!.display_name_override = 'Corrected'
    const after = await loadAnnualEdition(db, 2027, TZ, later)
    expect(before.months[11]).toMatchObject({ status: 'complete', partial: false, plays: 0, minutes: 0 }) // a silent month, not a missing one
    expect(after.stats.overview.totalListens).toBe(before.stats.overview.totalListens + 1)
    expect(after.months[11]).toMatchObject({ plays: 1, topAlbum: { albumName: 'Corrected' } })
  }, 60_000)

  it('survives a year with no plays', async () => {
    const db = mockDb(new Date('2027-01-01T08:00:00Z'))
    db.tables.listens = []
    db.rows('sync_log')[0].completed_at = '2027-02-02T12:00:00Z'
    const e = await loadAnnualEdition(db, 2027, TZ, new Date('2027-02-02T20:00:00Z'))
    expect(e.stats.overview.totalListens).toBe(0)
    expect(e.months.map(m => m.status).slice(0, 3)).toEqual(['complete', 'current', 'future'])
    expect([e.race, e.comparison, e.lead.plays, e.milestones]).toEqual([null, null, null, []])
  })
})
