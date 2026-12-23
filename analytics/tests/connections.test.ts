import { describe, expect, it } from 'vitest'
import { estimateListenDurations, type DurationListen } from '@/analytics/site/listening-time'
import fx from './fixtures/connection-cases.json'

describe('time by connection (shared with Python: fixtures/connection-cases.json)', () => {
  it.each(fx.cases)('$name', ({ listens, ms }) => {
    for (const rows of [listens, [...listens].reverse()]) {
      const { byId } = estimateListenDurations(rows as unknown as DurationListen[], {}, null)
      expect(Object.fromEntries([...byId].map(([id, d]) => [id, d.ms]))).toEqual(ms)
    }
  })
})
