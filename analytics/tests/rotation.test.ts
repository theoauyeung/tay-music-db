import { beforeEach, describe, it, expect, vi } from 'vitest'
import { FakeDb } from '@/data/database/memory'

let lastRun: unknown = null
vi.mock('@/data/database/settings', () => ({ getAnalyticsConfig: async () => lastRun }))
import { currentSnapshotDate, loadRotation } from '@/analytics/site/rotation'

const db = new FakeDb()
const row = (snapshot_date: string, rotation_type: string, rank: number) => ({ snapshot_date, rotation_type, rank, entity_id: `${rotation_type}${rank}` })
beforeEach(() => {
  db.tables.rotation_snapshots = [row('2027-03-01', 'new', 2), row('2027-03-01', 'new', 1), row('2027-03-01', 'back', 1), row('2027-02-28', 'new', 1)]
})

describe('loadRotation', () => {
  it('keeps the last run after midnight UTC, before the next run', async () => {
    lastRun = '2027-03-01'
    const r = await loadRotation(db, new Date('2027-03-02T05:00:00Z'))
    expect([r.new.map(x => x.entity_id), r.back.map(x => x.entity_id)]).toEqual([['new1', 'new2'], ['back1']])
  })
  it('shows nothing after a run in which nothing qualified', async () => {
    lastRun = '2027-03-02'
    expect(await loadRotation(db, new Date('2027-03-02T12:00:00Z'))).toEqual({ new: [], back: [] })
  })
  it('shows nothing before the first run or when the job has stopped', () => {
    expect(currentSnapshotDate(null, new Date())).toBeNull()
    expect(currentSnapshotDate('2027-03-01', new Date('2027-03-08T12:00:00Z'))).toBe('2027-03-01')
    expect(currentSnapshotDate('2027-03-01', new Date('2027-03-10T00:00:00Z'))).toBeNull()
  })
})
