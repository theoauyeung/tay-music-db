import { afterEach, describe, expect, it, vi } from 'vitest'
import { readLastSync, statsUrl, syncMessage } from '@/app/sync'

const answer = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body })))
afterEach(() => vi.unstubAllGlobals())

describe('Sync now', () => {
  it('reads statistics from a new address after every sync, and the same one until then', () => {
    const a = '2027-01-01T20:57:51.927+00:00', b = '2027-01-01T22:41:02.100+00:00'
    expect(statsUrl('weekly', 0, a)).toBe(statsUrl('weekly', 0, a))
    expect(statsUrl('weekly', 0, a)).not.toBe(statsUrl('weekly', 0, b))
    expect(statsUrl('monthly', -1, null)).toBe('/api/stats/monthly?offset=-1')
  })

  it('goes by the newest sync that finished', async () => {
    answer({ logs: [{ status: 'running', completed_at: null }, { status: 'failed', completed_at: '2027-01-03' }, { status: 'completed', completed_at: '2027-01-02' }, { status: 'completed', completed_at: '2027-01-01' }] })
    expect(await readLastSync()).toBe('2027-01-02')
    answer(null, false)
    expect(await readLastSync()).toBeNull()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await readLastSync()).toBeNull()
  })

  it('says why nothing changed', () => {
    expect(syncMessage({ imported: 5, newest: 1 })).toBe('Synced: 5 new plays')
    expect(syncMessage({ imported: 0, newest: Date.parse('2027-03-01T20:37:15Z') / 1000 }, 'America/Los_Angeles').replace(/\u202f/g, ' '))
      .toBe('Synced: nothing new at ListenBrainz yet. The latest one there is from Mon 12:37 PM. Plays can take an hour or two to get there.')
    expect(syncMessage({ imported: 0, newest: null })).not.toContain('latest')
  })
})
