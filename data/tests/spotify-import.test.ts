import { beforeEach, describe, it, expect, vi } from 'vitest'
import { FakeDb } from '@/data/database/memory'

let db = new FakeDb()
vi.mock('@/data/database/server', () => ({ createServerClient: () => db }))
vi.mock('@/data/database/settings', () => ({ getAnalyticsConfigNumber: async (_: string, d: number) => d }))

import { heardInHistory } from '@/data/spotify/first-heard'
import { finishImport, importBatch, ImportRefused } from '@/data/spotify/import'
import { ingestBatch } from '@/data/listenbrainz/ingest'
import type { HistoryStream } from '@/data/spotify/types'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 15, 0, minute)).toISOString()
const stream = (minute: number, track: string, ms = 180_000): HistoryStream =>
  ({ ts: at(minute), ms, track, artist: 'Lead', album: 'Album', uri: `spotify:track:${track}`, start: null, end: null, skipped: null })
const stored = (minute: number, track: string) =>
  ({ id: `lb-${minute}`, listened_at: at(minute), track_name: track, artist_name: 'Lead', source: 'listenbrainz', canonical_key: `norm:${minute}:${track}`, spotify_track_id: null, duration_ms: 240_000 })

beforeEach(() => { db = new FakeDb() })

describe('importBatch', () => {
  it('adds only plays the archive lacks, and measures the ones it has', async () => {
    db.tables.listens = [stored(10, 'A'), stored(20, 'B')]
    const r = await importBatch([stream(10, 'A', 60_000), stream(15, 'C'), stream(16, 'D', 5_000), stream(20, 'B')])
    expect(r).toEqual({ received: 4, matched: 2, added: 1, short: 1, repeated: 0 })
    expect(db.rows('listens')).toHaveLength(3)
    expect(db.rows('listens').find(l => l.id === 'lb-10')).toMatchObject({ duration_ms: 60_000, source: 'listenbrainz' })
  })

  it("keeps Spotify's time when ListenBrainz sends the play again", async () => {
    const lb = { listened_at: Date.parse(at(10)) / 1000, recording_msid: 'm', track_metadata: { track_name: 'A', artist_name: 'Lead', additional_info: { duration_ms: 240_000 } } }
    await ingestBatch(db as never, [lb] as never)
    await importBatch([stream(10, 'A', 60_000)])
    await ingestBatch(db as never, [lb] as never)
    expect(db.rows('listens')).toHaveLength(1)
    expect(db.rows('listens')[0]).toMatchObject({ duration_ms: 60_000, raw_data: { spotify_history: { ts: at(10), ms: 60_000 }, track_metadata: { track_name: 'A' } } })
  })

  it('adds nothing the second time', async () => {
    db.tables.listens = [stored(10, 'A')]
    const batch = [stream(10, 'A'), stream(15, 'C')]
    await importBatch(batch)
    expect(await importBatch(batch)).toMatchObject({ matched: 1, added: 0, repeated: 1 })
    expect(db.rows('listens')).toHaveLength(2)
  })

  it('refuses, and writes nothing, when the sources do not line up', async () => {
    db.tables.listens = Array.from({ length: 30 }, (_, i) => stored(i * 4, `S${i}`))
    const shifted = Array.from({ length: 30 }, (_, i) => stream(i * 4 + 2, `S${i}`, 30_000))
    await expect(importBatch(shifted)).rejects.toThrow(ImportRefused)
    expect(db.rows('listens')).toHaveLength(30)
    expect(db.rows('listens').every(l => l.duration_ms === 240_000)).toBe(true)
  })

  it('handles more rows than one database page', async () => {
    const many = Array.from({ length: 1500 }, (_, i) => stream(i * 4, `T${i}`))
    expect(await importBatch(many)).toMatchObject({ added: 1500 })
    await finishImport(1500)
    expect(db.rows('entity_listen_summary').filter(r => r.entity_type === 'history_song')).toHaveLength(1500)
    expect(db.rows('sync_log')[0]).toMatchObject({ status: 'completed', listens_imported: 1500 })
  })
})

describe('after the import', () => {
  it('knows who was heard before a date', async () => {
    await importBatch([stream(10, 'A')])
    await finishImport(1)
    const ask = (minute: number) => heardInHistory(db, new Date(at(minute)), ['LEAD', 'Other'], [{ artist: 'Lead', title: 'A (feat. Guest)' }])
    const later = await ask(60)
    expect([later.artist('Lead'), later.artist('Other'), later.song('Lead', 'A (feat. Guest)')]).toEqual([true, false, true])
    expect((await ask(5)).artist('Lead')).toBe(false)
  })

  it('a late ListenBrainz submission of an imported play is not added again', async () => {
    await importBatch([stream(10, 'A')])
    const listen = (minute: number, track: string) => ({
      listened_at: Date.parse(at(minute)) / 1000, recording_msid: `m-${track}`,
      track_metadata: { track_name: track, artist_name: 'Lead' },
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await ingestBatch(db as any, [listen(10, 'A'), listen(30, 'New')])
    expect(r.errors).toEqual([])
    expect(db.rows('listens').map(l => l.track_name).sort()).toEqual(['A', 'New'])
  })
})
