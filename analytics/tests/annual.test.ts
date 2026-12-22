import { describe, expect, it } from 'vitest'
import { defaultEdition, editionAt, monthStatus, newestEdition } from '@/analytics/site/annual/edition'
import { findMilestones, newArtistCandidates } from '@/analytics/site/annual/milestones'
import { buildRace, RACE_LINES } from '@/analytics/site/annual/race'
import type { CreditRow } from '@/analytics/site/rankings'
import { MOCK_TIMEZONE as TZ, STAGES } from '@/app/yearly/preview/mock'

describe('the life of an edition', () => {
  const stage = (year: number, iso: string) => editionAt(year, new Date(iso), TZ).stage
  it('opens at midnight Pacific on 1 February and completes at midnight on 1 January', () => {
    expect(stage(2027, '2027-02-01T07:59:59Z')).toBe('locked')
    expect(stage(2027, '2027-02-01T08:00:00Z')).toBe('open')
    expect(stage(2027, '2028-01-01T07:59:59Z')).toBe('open')
    expect(stage(2027, '2028-01-01T08:00:00Z')).toBe('complete')
  })
  it('counts only months that are over', () => {
    expect(editionAt(2027, STAGES.july.now, TZ).monthsComplete).toBe(6)
    expect(editionAt(2027, new Date('2027-12-31T20:00:00Z'), TZ).monthsComplete).toBe(11)
    expect(editionAt(2027, STAGES.december.now, TZ).monthsComplete).toBe(12)
  })
  it('keeps last year on show through January, with the new year a step away', () => {
    expect(defaultEdition(new Date('2026-12-21T20:00:00Z'), TZ)).toBe(2027)
    expect(defaultEdition(new Date('2028-01-15T20:00:00Z'), TZ)).toBe(2027)
    expect(newestEdition(new Date('2028-01-15T20:00:00Z'), TZ)).toBe(2028)
    expect(defaultEdition(new Date('2028-02-01T20:00:00Z'), TZ)).toBe(2028)
  })
})

describe('month states', () => {
  const now = { today: '2027-07-14', trackingStart: '2026-12-14', syncedThrough: '2027-07-14' }
  const m = (start: string, end: string, plays = 0) => ({ start, end, plays })
  it('tells a silent month from one to come, one not synced and one before tracking', () => {
    expect(monthStatus(m('2027-06-01', '2027-06-30'), now)).toEqual({ status: 'complete', partial: false })
    expect(monthStatus(m('2027-07-01', '2027-07-31'), now)).toEqual({ status: 'current', partial: false })
    expect(monthStatus(m('2027-08-01', '2027-08-31'), now)).toEqual({ status: 'future', partial: false })
    expect(monthStatus(m('2027-07-01', '2027-07-31'), { ...now, syncedThrough: '2027-06-20' })).toEqual({ status: 'no-data', partial: false })
    expect(monthStatus(m('2026-11-01', '2026-11-30'), now)).toEqual({ status: 'untracked', partial: false })
  })
  it('marks months tracked in part', () => {
    expect(monthStatus(m('2026-12-01', '2026-12-31', 9), now)).toEqual({ status: 'complete', partial: true })
    expect(monthStatus(m('2027-06-01', '2027-06-30', 9), { ...now, syncedThrough: '2027-06-20' })).toEqual({ status: 'complete', partial: true })
  })
})

describe('the race', () => {
  const play = (id: string, day: string) => ({ id, listened_at: `${day}T20:00:00Z` })
  const solo = (listen_id: string, who: string, credit = 1): CreditRow => ({ listen_id, artist_key: who, artist_mbid: who, artist_name: who, role: 'primary', credit, share: credit })

  it('keeps a line for an artist who led and dropped out of the top', () => {
    const listens = [], credits: CreditRow[] = []
    for (let d = 1; d <= 4; d++) { listens.push(play(`old${d}`, `2027-01-0${d}`)); credits.push(solo(`old${d}`, 'Old Leader')) }
    for (let a = 0; a < 8; a++) for (let k = 0; k < 6; k++) { const id = `n${a}-${k}`; listens.push(play(id, '2027-01-10')); credits.push(solo(id, `New ${a}`)) }
    const race = buildRace(listens, credits, new Map(listens.map(l => [l.id, 200_000])), TZ, '2027-01-01', '2027-01-12')!
    expect(race.field.plays).toHaveLength(RACE_LINES)
    expect(race.field.plays).toContain('Old Leader')
    const old = race.artists.find(a => a.key === 'Old Leader')!
    expect([old.ranks.plays[3], old.ranks.plays.at(-1)]).toEqual([1, 9])
    expect(race.leaders.plays[0]).toEqual({ name: 'Old Leader', days: 9 })
  })

  it('ranks by weighted credit while counting actual plays', () => {
    const listens = [play('a', '2027-01-01'), play('b', '2027-01-01'), play('c', '2027-01-01')]
    const credits = [solo('a', 'Solo'), solo('b', 'Shared', 0.4), solo('c', 'Shared', 0.4)]
    const race = buildRace(listens, credits, new Map(), TZ, '2027-01-01', '2027-01-01')!
    expect(race.field.plays).toEqual(['Solo', 'Shared'])
    expect(race.artists.find(a => a.key === 'Shared')!.totals.plays).toEqual([2])
  })
})

describe('moments', () => {
  const listen = (id: string, iso: string, song = id) => ({ id, listened_at: iso, track_name: song, artist_name: 'A', release_group_mbid: null, song_key: song })
  const credit = (listen_id: string, who: string): CreditRow => ({ listen_id, artist_key: who, artist_mbid: null, artist_name: who, role: 'primary', credit: 1, share: 1 })
  const many = (who: string, from: string, n: number) => Array.from({ length: n }, (_, i) => ({ l: listen(`${who}${from}${i}`, `${from}T${String(10 + i).padStart(2, '0')}:00:00.000Z`, `${who}${i}`), c: credit(`${who}${from}${i}`, who) }))

  it('calls an artist new only once there is history to compare with, and never if known before', () => {
    const plays = [...many('Early', '2027-01-05', 9), ...many('Late', '2027-03-05', 6), ...many('Known', '2027-03-06', 8)]
    const found = newArtistCandidates(plays.map(p => p.l), plays.map(p => p.c), new Set(['Known']), TZ, '2026-12-14')
    expect(found.map(a => a.name)).toEqual(['Late'])
  })
  it('measures a comeback from the break, and shows nothing when too little is supported', () => {
    const plays = [...many('Back', '2027-01-05', 2), ...many('Back', '2027-03-20', 6)]
    const base = { listens: plays.map(p => p.l), credits: plays.map(p => p.c), newArtist: null, timezone: TZ }
    const records = { mostListensInADay: { date: '2027-03-20', listens: 6 }, mostRepeatedTrack: null, longestStreak: { days: 3, start: '2027-01-05', end: '2027-01-07' } }
    expect(findMilestones({ ...base, records })).toEqual([]) // too few moments to fill the section
    const more = findMilestones({ ...base, records, newArtist: { name: 'N', mbid: null, first: '2027-03-01', plays: 7 } })
    expect(more.find(m => m.kind === 'comeback')).toMatchObject({ date: '2027-03-20', daysAway: 74, value: 6 })
    expect(more.map(m => m.date)).toEqual([...more.map(m => m.date)].sort())
  })
})
