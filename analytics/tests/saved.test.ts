import { describe, expect, it, vi } from 'vitest'
import { loadPeriodPlays, statsFor } from '@/analytics/site/engine'
import { getCurrentMonth, getCurrentWeek } from '@/analytics/site/periods'
import { fingerprint, isFinished, relink } from '@/analytics/site/saved'
import { MOCK_TIMEZONE as TZ, mockDb } from '@/app/yearly/preview/mock'

const NOW = new Date('2027-04-10T20:00:00Z')
const week = getCurrentWeek(TZ, new Date('2027-03-10T20:00:00Z'))
const month = getCurrentMonth(TZ, new Date('2027-03-10T20:00:00Z'))
type Db = ReturnType<typeof mockDb>
const playsIn = (db: Db, p = week) => db.rows('listens').filter(l => +new Date(l.listened_at) >= +p.start && +new Date(l.listened_at) < +p.end)
const add = (db: Db, listened_at: string) => db.rows('listens').push({ ...db.rows('listens')[0], id: listened_at, canonical_key: listened_at, listened_at })

describe('the fingerprint of a finished week', () => {
  it('stays the same while nothing it depends on changes', async () => {
    const db = mockDb(NOW), before = await fingerprint(db, week)
    add(db, '2027-04-05T12:00:00.000Z') // a later week
    db.rows('albums').push({ release_group_mbid: 'elsewhere', artwork_url: 'x' })
    ;(db.tables.analytics_config ??= []).push({ key: 'rotation.last_run', value: '2027-04-10' })
    expect(await fingerprint(db, week)).toBe(before)
  })

  const changes: Array<[string, (db: Db) => void]> = [
    ['a late play', db => add(db, '2027-03-10T12:34:56.000Z')],
    ['a play in the week it is compared with', db => add(db, '2027-03-03T12:34:56.000Z')],
    ['earlier history', db => add(db, '2026-01-01T12:00:00.000Z')],
    ['a removed play', db => { db.tables.listens = db.rows('listens').filter(l => l !== playsIn(db)[0]) }],
    ['a play moved to another album', db => { playsIn(db)[0].release_group_mbid = 'other' }],
    ['a later match', db => { playsIn(db)[0].recording_mbid = 'other' }],
    ['a renamed album', db => { db.rows('albums').find(a => a.release_group_mbid === playsIn(db).find(l => l.release_group_mbid)!.release_group_mbid)!.display_name_override = 'New' }],
    ['a new cover', db => { db.rows('albums').find(a => a.release_group_mbid === playsIn(db).find(l => l.release_group_mbid)!.release_group_mbid)!.artwork_url = 'https://x.org/new.jpg' }],
    ['a setting', db => { (db.tables.analytics_config ??= []).push({ key: 'listens.min_ms_played', value: 10_000 }) }],
  ]
  it.each(changes)('changes with %s', async (_, change) => {
    const db = mockDb(NOW), before = await fingerprint(db, week)
    change(db)
    expect(await fingerprint(db, week)).not.toBe(before)
  })

  it('changes with a track length, a credit and an artist photo', async () => {
    const db = mockDb(NOW)
    const rec = 'rec-x'
    playsIn(db)[0].recording_mbid = rec
    const seen = [await fingerprint(db, week)]
    const track = { recording_mbid: rec, duration_ms: 1000 as number | null }, artist = { artist_mbid: 'art-x', image_broken: false, photo_url: 'a' }
    const steps = [() => db.rows('tracks').push(track), () => { track.duration_ms = 2000 },
      () => db.rows('artist_credits').push({ id: 'c', entity_type: 'recording', entity_mbid: rec, artist_mbid: 'art-x', credited_name: 'X', join_phrase: '', position: 0 }),
      () => db.rows('artists').push(artist), () => { artist.photo_url = 'b' }]
    for (const step of steps) { step(); seen.push(await fingerprint(db, week)) }
    expect(new Set(seen).size).toBe(6)
  })

  it('fails rather than fingerprint a failed read', async () => {
    const db = mockDb(NOW), from = db.from.bind(db)
    vi.spyOn(db, 'from').mockImplementation((t: string) => t === 'analytics_config'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? { select: () => ({ in: () => ({ order: async () => ({ data: null, error: { message: 'timeout' } }) }) }) } as any : from(t))
    await expect(fingerprint(db, week)).rejects.toThrow('timeout')
  })
})

describe('saved statistics', () => {
  it('are only for periods that are over', () => {
    expect(isFinished(week, NOW)).toBe(true)
    expect(isFinished(getCurrentWeek(TZ, NOW), NOW)).toBe(false)
    expect(isFinished({ ...week, type: 'range' }, NOW)).toBe(false)
  })

  it('give the same answer later as working them out again, links included', async () => {
    const db = mockDb(NOW)
    const at = async (now: Date) => JSON.parse(JSON.stringify(await statsFor(db, month, await loadPeriodPlays(db, month), { timezone: TZ, topN: 10, now })))
    const later = new Date('2027-05-20T20:00:00Z')
    const saved = await at(NOW), fresh = await at(later)
    expect(saved.calendar).not.toEqual(fresh.calendar) // the links count back from today
    expect(JSON.parse(JSON.stringify(relink(saved, '2027-05-20')))).toEqual(fresh)
  }, 30_000)
})
