import { beforeEach, describe, it, expect } from 'vitest'
import { FakeDb } from '@/data/database/memory'
import { groupByCanonical, normalizeEntry } from '@/data/listenbrainz/canonicalize'
import { ingestBatch } from '@/data/listenbrainz/ingest'
import type { LBListen } from '@/data/listenbrainz/types'

const T = Date.UTC(2026, 11, 15, 20, 15) / 1000

/** A submission from one of the two connections. */
function sub(via: 'spotify' | 'lastfm', offset: number, track = 'WE SAW THE SUN!', recording?: string): LBListen {
  return {
    listened_at: T + offset,
    recording_msid: `${via}-${track}-${offset}`,
    track_metadata: {
      track_name: track,
      artist_name: 'Lil Yachty',
      mbid_mapping: recording ? { recording_mbid: recording } : undefined,
      additional_info: via === 'spotify'
        ? { submission_client: 'listenbrainz', spotify_id: 'https://open.spotify.com/track/abc', duration_ms: 200_000 }
        : { submission_client: 'ListenBrainz lastfm importer v2' },
    },
  } as LBListen
}

const groups = (subs: LBListen[]) => groupByCanonical(subs.map(normalizeEntry)).representatives.length

describe('one playback, a second or two apart', () => {
  it('merges the two connections 1 or 2 seconds apart', () => {
    expect(groups([sub('spotify', 0), sub('lastfm', 1)])).toBe(1)
    expect(groups([sub('spotify', 0), sub('lastfm', 2)])).toBe(1)
  })

  it('keeps plays 3 or more seconds apart separate', () => {
    expect(groups([sub('spotify', 0), sub('lastfm', 3)])).toBe(2)
  })

  it('keeps a real replay 11 seconds later, reported by both connections, as two plays', () => {
    expect(groups([sub('spotify', 0), sub('lastfm', 0), sub('spotify', 11), sub('lastfm', 11)])).toBe(2)
  })

  it('never merges different titles', () => {
    expect(groups([sub('spotify', 0), sub('lastfm', 1, 'Another Song')])).toBe(2)
  })

  it('measures from the first submission, so a chain does not grow', () => {
    expect(groups([sub('spotify', 0), sub('lastfm', 2), sub('spotify', 4)])).toBe(2)
  })

  it('prefers the richer submission whichever arrives first', () => {
    const [rep] = groupByCanonical([sub('lastfm', 0, undefined, 'rec'), sub('spotify', 1, undefined, 'rec')].map(normalizeEntry)).representatives
    expect(rep.spotifyTrackId).toBe('abc')
  })
})

describe('ingest across runs', () => {
  let db: FakeDb
  beforeEach(() => { db = new FakeDb() })

  it('links a later submission 1 second off to the stored play instead of adding one', async () => {
    await ingestBatch(db as never, [sub('spotify', 0, undefined, 'rec')])
    const r = await ingestBatch(db as never, [sub('lastfm', 1, undefined, 'rec')])
    expect(r.errors).toEqual([])
    expect(db.rows('listens')).toHaveLength(1)
    const id = db.rows('listens')[0].id
    expect(db.rows('lb_raw_entries').map(e => e.listen_id)).toEqual([id, id])
  })

  it('upgrades a stored unmatched play when the matched one arrives a second off', async () => {
    await ingestBatch(db as never, [sub('spotify', 0)])
    expect(db.rows('listens')[0].canonical_key.startsWith('norm:')).toBe(true)
    await ingestBatch(db as never, [sub('lastfm', 1, undefined, 'rec')])
    const rows = db.rows('listens')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ canonical_key: `mb:${T + 1}:rec`, recording_mbid: 'rec' })
    expect(db.rows('lb_raw_entries').every(e => e.listen_id === rows[0].id)).toBe(true)
  })

  it('counts only plays that were not stored before as new', async () => {
    const first = [sub('spotify', 0, 'One', 'a'), sub('spotify', 300, 'Two', 'b')]
    expect(await ingestBatch(db as never, first)).toMatchObject({ canonicalEventsCreated: 2, canonicalEventsUpdated: 0 })
    expect(await ingestBatch(db as never, first)).toMatchObject({ canonicalEventsCreated: 0, canonicalEventsUpdated: 2 })
    expect(await ingestBatch(db as never, [...first, sub('spotify', 600, 'Three', 'c')])).toMatchObject({ canonicalEventsCreated: 1, canonicalEventsUpdated: 2 })
    expect(db.rows('listens')).toHaveLength(3)
  })

  it('still stores a replay a few seconds later', async () => {
    await ingestBatch(db as never, [sub('spotify', 0, undefined, 'rec')])
    await ingestBatch(db as never, [sub('spotify', 11, undefined, 'rec')])
    expect(db.rows('listens')).toHaveLength(2)
  })
})
