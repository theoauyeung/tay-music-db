import { describe, expect, it } from 'vitest'
import { measure, requirements } from '@/analytics/site/observatory/readiness'
import type { CreditRow } from '@/analytics/site/attribution'

const TZ = 'America/Los_Angeles'
const play = (id: string, listened_at: string, song_key = 'a') => ({ id, listened_at, song_key })
const credit = (listen_id: string, artist_key: string, role: CreditRow['role'] = 'primary'): CreditRow =>
  ({ listen_id, artist_key, artist_mbid: null, artist_name: artist_key, role, credit: 1, share: 1 })

describe('measure', () => {
  it('counts nothing in an empty archive', () => {
    expect(Object.values(measure([], [], TZ, new Date())).every(v => v === 0)).toBe(true)
  })

  it('splits sessions at a long silence and days at local midnight', () => {
    const m = measure([
      play('1', '2027-01-05T07:50:00Z'), // 23:50 on the 4th, Pacific
      play('2', '2027-01-05T08:10:00Z'), // 00:10 on the 5th, same session
      play('3', '2027-01-05T09:00:00Z'),
    ], [], TZ, new Date('2027-01-06T20:00:00Z'))
    expect([m.sessions, m.listening_days, m.plays]).toEqual([2, 2, 3])
  })

  it('counts only finished weeks and months tracked from their first day, skipping gaps', () => {
    // First play on Thursday 31 December 2026; then January and March, nothing in February
    const days = ['2026-12-31', '2027-01-04', '2027-01-12', '2027-03-02', '2027-03-30', '2027-04-07']
    const m = measure(days.map((d, i) => play(String(i), `${d}T20:00:00Z`)), [], TZ, new Date('2027-04-08T20:00:00Z'))
    expect(m.full_months).toBe(2)
    expect(m.full_weeks).toBe(4)
  })

  it('needs ten plays for a repeat song and five as a main artist for a regular', () => {
    const plays = Array.from({ length: 10 }, (_, i) => play(String(i), `2027-01-05T1${i}:00:00Z`))
    const credits = [...plays.slice(0, 5).map(p => credit(p.id, 'x')), ...plays.map(p => credit(p.id, 'guest', 'featured')), ...plays.slice(0, 4).map(p => credit(p.id, 'y'))]
    const m = measure(plays, credits, TZ, new Date('2027-01-06T20:00:00Z'))
    expect([m.repeat_songs, m.regular_artists]).toEqual([1, 1])
    expect(measure(plays.slice(1), credits, TZ, new Date('2027-01-06T20:00:00Z')).repeat_songs).toBe(0)
  })
})

it('every study has minimums the site can measure', () => {
  const have = measure([], [], TZ, new Date())
  for (const f of ['obsession_analysis', 'musical_universe', 'wrapped_forecast', 'listening_states'] as const) {
    const rows = requirements(f, have)
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(r).toEqual({ metric: r.metric, label: expect.any(String), have: 0, need: expect.any(Number) })
  }
})
