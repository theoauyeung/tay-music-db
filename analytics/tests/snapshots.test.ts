import { describe, expect, it } from 'vitest'
import { keepSnapshots } from '@/analytics/site/observatory/snapshots'

const snap = (as_of: string, estimate: number) => ({ as_of, projected_minutes: { estimate, low: 0, high: 9, level: 0.8 }, leader: 'A', leader_probability: 0.5 })

describe('monthly forecasts', () => {
  it('are kept as first published, and a mid-month one is not kept', () => {
    const first = keepSnapshots([], [snap('2030-01-31', 1), snap('2030-02-12', 2)])
    expect(first.saved.map(s => s.as_of)).toEqual(['2030-01-31'])
    const later = keepSnapshots(first.saved, [snap('2030-01-31', 7), snap('2030-02-28', 8), snap('2030-03-05', 9)])
    expect(later.shown.map(s => s.projected_minutes.estimate)).toEqual([1, 8, 9])
    expect(later.saved.map(s => s.projected_minutes.estimate)).toEqual([1, 8])
  })

  it('of earlier years stay in the archive but off the page', () => {
    const r = keepSnapshots([snap('2030-12-31', 3)], [snap('2031-01-05', 4)])
    expect(r.saved).toHaveLength(1)
    expect(r.shown.map(s => s.as_of)).toEqual(['2031-01-05'])
  })
})
