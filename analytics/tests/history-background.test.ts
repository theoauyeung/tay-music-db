import { expect, it } from 'vitest'
import { loadPeriodPlays, statsFor } from '@/analytics/site/engine'
import { getCurrentMonth, getCurrentWeek, getCurrentYear } from '@/analytics/site/periods'
import { MOCK_TIMEZONE as TZ } from '@/app/yearly/preview/mock'
import { FakeDb } from '@/data/database/memory'

const NOW = new Date('2026-12-23T20:00:00Z')
const play = (id: string, listened_at: string, source: string) =>
  ({ id, canonical_key: id, listened_at, track_name: `T${id}`, artist_name: 'A', source, duration_ms: 200_000 })

it('imported history from before tracking began changes no figure', async () => {
  const db = new FakeDb()
  db.tables.listens = [play('1', '2026-12-15T20:00:00.000Z', 'listenbrainz'), play('2', '2026-12-16T20:00:00.000Z', 'spotify_history')]
  const figures = () => Promise.all([getCurrentWeek(TZ, new Date('2026-12-16T20:00:00Z')), getCurrentMonth(TZ, NOW), getCurrentYear(TZ, NOW)]
    .map(async p => statsFor(db, p, await loadPeriodPlays(db, p), { timezone: TZ, topN: 10, now: NOW })))
  const before = await figures()
  expect(before.map(s => s.overview.totalListens)).toEqual([2, 2, 2])
  for (const [i, at] of ['2024-05-01', '2026-12-02', '2026-12-10', '2026-12-13'].entries()) db.rows('listens').push(play(`h${i}`, `${at}T20:00:00.000Z`, 'spotify_history'))
  expect(await figures()).toEqual(before)
})
