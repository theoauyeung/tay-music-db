import { describe, it, expect } from 'vitest'
import { estimateListenDurations, DEFAULT_TRACK_MS } from '@/analytics/site/listening-time'

const L = (id: string, at: string, duration_ms: number | null, recording_mbid: string | null = null) =>
  ({ id, listened_at: at, duration_ms, recording_mbid })

describe('estimateListenDurations', () => {
  it('uses the listen duration, then the track table', () => {
    const r = estimateListenDurations(
      [L('a', '2026-12-01T10:00:00Z', 180_000), L('b', '2026-12-01T11:00:00Z', null, 'rec')],
      { rec: 200_000 }, null,
    )
    expect(r.byId.get('a')).toMatchObject({ ms: 180_000, known: true, capped: false })
    expect(r.byId.get('b')).toMatchObject({ ms: 200_000, known: true })
    expect(r.totalMs).toBe(380_000)
    expect(r.coverage).toBe(1)
    expect(r.imputedMs).toBe(0)
  })

  it('imputes unknown durations at the average known duration', () => {
    const r = estimateListenDurations(
      [L('a', '2026-12-01T10:00:00Z', 240_000), L('b', '2026-12-01T11:00:00Z', null)],
      {}, null,
    )
    expect(r.byId.get('b')).toMatchObject({ ms: 240_000, known: false })
    expect(r.coverage).toBe(0.5)
    expect(r.imputedMs).toBe(240_000)
  })

  it('falls back to a default when nothing in the period is known', () => {
    const r = estimateListenDurations([L('a', '2026-12-01T10:00:00Z', null)], {}, null)
    expect(r.byId.get('a')!.ms).toBe(DEFAULT_TRACK_MS)
  })

  it('caps a listen at the time since the previous listen ended (timestamps mark playback end)', () => {
    // "You Lost Me There": full play ends 05:03:21, restart ends 05:03:32
    const r = estimateListenDurations(
      [L('full', '2026-12-15T05:03:21Z', 363_260), L('restart', '2026-12-15T05:03:32Z', 363_260)],
      {}, '2026-12-15T04:57:04Z',
    )
    expect(r.byId.get('full')).toMatchObject({ ms: 363_260, capped: false })
    expect(r.byId.get('restart')).toMatchObject({ ms: 11_000, capped: true })
    expect(r.cappedListens).toBe(1)
  })

  it('uses the listen before the period to cap the first listen', () => {
    const r = estimateListenDurations([L('a', '2026-12-01T00:01:00Z', 200_000)], {}, '2026-11-30T23:59:30Z')
    expect(r.byId.get('a')!.ms).toBe(90_000)
  })
})

describe('skips (shared with Python: fixtures/skip-cases.json)', async () => {
  const { findSkips, withoutPlays } = await import('@/analytics/site/listening-time')
  const fx = (await import('./fixtures/skip-cases.json')).default

  it('finds the plays that ran under 30 seconds', () => {
    expect([...findSkips(fx.listens, fx.tracks, fx.min_ms)].sort()).toEqual(fx.skipped)
  })

  it('a higher minimum skips more', () => {
    expect(findSkips(fx.listens, fx.tracks, 90_000).has('g')).toBe(true)
  })

  it('withoutPlays recomputes the totals over the plays that count', () => {
    const est = estimateListenDurations(fx.listens, fx.tracks, null)
    const kept = withoutPlays(est, new Set(fx.skipped))
    expect(kept.byId.size).toBe(5)
    expect(kept.totalMs).toBe([...kept.byId.values()].reduce((s, d) => s + d.ms, 0))
    expect(kept.coverage).toBe(4 / 5)
    expect(kept.cappedListens).toBe(2) // g and h; d ran exactly its length
  })
})

describe('unmeasured minutes', () => {
  it('counts plays after a break of over an hour, not pauses or plays bounded by the one before', () => {
    const r = estimateListenDurations([
      L('first', '2026-12-01T10:00:00Z', 200_000),       // nothing before it: unmeasured
      L('next', '2026-12-01T10:03:25Z', 200_000),        // 5 s of idle: a normal gap between tracks
      L('cut', '2026-12-01T10:04:00Z', 200_000),         // cut by the gap: measured
      L('pause', '2026-12-01T10:20:00Z', 180_000),       // a 13-minute pause: left out of the figure
      L('after', '2026-12-01T11:30:00Z', 180_000),       // over an hour later: unmeasured
    ], {}, null)
    expect(['first', 'next', 'cut', 'pause', 'after'].map(id => r.byId.get(id)!.unmeasured)).toEqual([true, false, false, false, true])
    expect(r.unmeasuredMs).toBe(380_000)
  })

  it('a play before the period bounds the first one', () => {
    expect(estimateListenDurations([L('a', '2026-12-01T00:04:00Z', 200_000)], {}, '2026-12-01T00:00:30Z').unmeasuredMs).toBe(0)
  })
})

describe('songs paused and finished later (shared with Python: fixtures/paused-cases.json)', async () => {
  const { findSkips } = await import('@/analytics/site/listening-time')
  const fx = (await import('./fixtures/paused-cases.json')).default
  it.each(fx.cases.map(c => [c.name, c] as const))('%s', (_, c) => {
    expect([...findSkips(c.listens, {}, 30_000)].sort()).toEqual(c.skipped)
  })
})
