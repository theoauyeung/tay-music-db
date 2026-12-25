import { beforeAll, describe, expect, it } from 'vitest'
import { ANNUAL_TOP_N, loadAnnualEdition, type AnnualEdition } from '@/analytics/site/annual/load'
import { RACE_LINES } from '@/analytics/site/annual/race'
import { localDate } from '@/analytics/site/calendar'
import { MOCK_TIMEZONE as TZ, mockDb, STAGES } from '@/app/yearly/preview/mock'
import type { FakeDb } from '@/data/database/memory'

const LAST_DAY = { february: '2027-01-31', july: '2027-06-30', december: '2027-12-31' }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

describe.each(['february', 'july', 'december'] as const)('the edition in %s', stage => {
  const { now } = STAGES[stage]
  const db: FakeDb = mockDb(now)
  let e: AnnualEdition
  beforeAll(async () => { e = await loadAnnualEdition(db, 2027, TZ, now) }, 60_000)

  it('adds up across months and days', () => {
    const o = e.stats.overview
    expect(sum(e.months.map(m => m.plays))).toBe(o.totalListens)
    expect(sum(e.months.map(m => m.minutes))).toBe(o.estimatedMinutes)
    expect(sum(e.stats.temporal.byDate.map(d => d.listens))).toBe(o.totalListens)
    expect(sum(e.stats.temporal.byHour)).toBe(o.totalListens)
    expect(e.daysWithMusic).toBe(e.stats.temporal.byDate.length)
    expect(o.totalListens + o.skippedListens).toBe(db.rows('listens').filter(l => localDate(l.listened_at, TZ) <= LAST_DAY[stage]).length)
  })
  it('counts artists, tracks and albums once a year, not once a month', () => {
    const o = e.stats.overview
    const active = e.months.filter(m => m.plays > 0)
    expect(o.uniqueTracks).toBeGreaterThanOrEqual(Math.max(...active.map(m => m.uniqueTracks)))
    if (active.length > 1) {
      expect(o.uniqueTracks).toBeLessThan(sum(active.map(m => m.uniqueTracks)))
      expect(o.uniqueArtists).toBeLessThan(sum(active.map(m => m.uniqueArtists)))
      expect(o.uniqueAlbums).toBeLessThan(sum(active.map(m => m.uniqueAlbums)))
    } else expect(o.uniqueTracks).toBe(active[0].uniqueTracks)
  })
  it('averages over the days of the finished months', () => {
    const days = { february: 31, july: 181, december: 365 }[stage]
    expect(e.stats.overview.avgDailyMinutes).toBeCloseTo(e.stats.overview.estimatedMinutes! / days, 0)
  })
  it('ranks up to 25 and describes the number one', () => {
    for (const list of Object.values(e.stats.rankings)) expect(list.plays.length).toBeLessThanOrEqual(ANNUAL_TOP_N)
    expect(e.stats.rankings.tracks.plays).toHaveLength(ANNUAL_TOP_N)
    for (const metric of ['plays', 'minutes'] as const) {
      const top = e.stats.rankings.artists[metric][0], lead = e.lead[metric]!
      expect(sum(lead.byMonth.plays.map(v => v ?? 0))).toBe(top.listens)
      expect(Math.abs(sum(lead.byMonth.minutes.map(v => v ?? 0)) - top.estimatedMinutes!)).toBeLessThanOrEqual(6)
      expect(lead.days).toBeLessThanOrEqual(e.daysWithMusic)
    }
  })
  it('shows each month in its own state', () => {
    const states = e.months.map(m => m.status)
    const over = { february: 1, july: 6, december: 12 }[stage]
    expect(states.slice(0, over).every(s => s === 'complete')).toBe(true)
    if (over < 12) expect(states[over]).toBe('current')
    expect(states.slice(over + 1).every(s => s === 'future')).toBe(true)
    expect(e.months.filter(m => m.status === 'future').every(m => m.link === null)).toBe(true)
  })
  it('opens the race and the comparison after two finished months', () => {
    expect(!!e.race).toBe(stage !== 'february')
    expect(!!e.comparison).toBe(stage !== 'february')
  })
  it('ends the race on the ranking itself, at the last day with data', () => {
    if (!e.race) return
    expect(e.race.days.at(-1)).toBe(e.through)
    expect(e.through).toBe(LAST_DAY[stage])
    for (const metric of ['plays', 'minutes'] as const) {
      expect(e.race.field[metric].length).toBeLessThanOrEqual(RACE_LINES)
      const ranking = e.stats.rankings.artists[metric]
      for (const key of e.race.field[metric]) {
        const a = e.race.artists.find(x => x.key === key)!
        const row = ranking[a.ranks[metric].at(-1)! - 1]
        if (row) expect([row.name, row.listens, row.estimatedMinutes]).toEqual([a.name, a.totals.plays.at(-1), a.totals.minutes.at(-1)])
      }
      expect(sum(e.race.leaders[metric].map(l => l.days))).toBeLessThanOrEqual(e.race.days.length)
    }
  })
  it('offers four to six moments, all within the year so far', () => {
    expect(e.milestones.length === 0 || (e.milestones.length >= 4 && e.milestones.length <= 6)).toBe(true)
    expect(e.milestones.every(m => m.date >= '2027-01-01' && m.date <= e.through)).toBe(true)
  })
})
