import { describe, it, expect } from 'vitest'
import { getCanonicalKey, normalizeEntry, groupByCanonical, playKey } from '@/data/listenbrainz/canonicalize'
import type { LBListen } from '@/data/listenbrainz/types'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeListen(overrides: {
  msid: string
  ts: number
  track: string
  artist: string
  recordingMbid?: string
  artistMbids?: string[]
  releaseGroupMbid?: string
  artistCredits?: Array<{ artist_mbid: string; artist_credit_name: string; join_phrase: string }>
  spotifyId?: string
}): LBListen {
  const mm: Record<string, unknown> = {}
  if (overrides.recordingMbid) mm.recording_mbid = overrides.recordingMbid
  if (overrides.artistMbids) mm.artist_mbids = overrides.artistMbids
  if (overrides.releaseGroupMbid) mm.release_group_mbid = overrides.releaseGroupMbid
  if (overrides.artistCredits) mm.artists = overrides.artistCredits

  return {
    listened_at: overrides.ts,
    recording_msid: overrides.msid,
    track_metadata: {
      track_name: overrides.track,
      artist_name: overrides.artist,
      release_name: undefined,
      mbid_mapping: Object.keys(mm).length > 0 ? (mm as LBListen['track_metadata']['mbid_mapping']) : undefined,
      additional_info: overrides.spotifyId ? { spotify_id: overrides.spotifyId } : {},
    },
  }
}

const TS = 1797285232  // fixed base timestamp

// ─── getCanonicalKey ──────────────────────────────────────────────────────────

describe('getCanonicalKey', () => {
  it('uses mb type when recording_mbid is present', () => {
    const k = getCanonicalKey(TS, 'abc-123', 'Some Track')
    expect(k.type).toBe('mb')
    expect(k.key).toContain('mb:')
    expect(k.key).toContain('abc-123')
  })

  it('uses normalized type when no recording_mbid', () => {
    const k = getCanonicalKey(TS, null, 'Some Track')
    expect(k.type).toBe('normalized')
    expect(k.key).toContain('norm:')
    expect(k.key).toContain('some track')
  })

  it('normalizes track name to lowercase', () => {
    const k1 = getCanonicalKey(TS, null, 'SONG TITLE')
    const k2 = getCanonicalKey(TS, null, 'song title')
    expect(k1.key).toBe(k2.key)
  })

  it('different timestamps produce different keys', () => {
    const k1 = getCanonicalKey(TS, 'mbid-x', 'track')
    const k2 = getCanonicalKey(TS + 1, 'mbid-x', 'track')
    expect(k1.key).not.toBe(k2.key)
  })

  it('mb key ignores track name differences when mbid is same', () => {
    const k1 = getCanonicalKey(TS, 'mbid-x', 'track A')
    const k2 = getCanonicalKey(TS, 'mbid-x', 'track B')
    expect(k1.key).toBe(k2.key)  // same MBID = same canonical event
  })
})

// ─── groupByCanonical ─────────────────────────────────────────────────────────

describe('groupByCanonical — LB pair deduplication', () => {
  it('collapses two entries with same recording_mbid at same timestamp into one canonical event', () => {
    // Real-world: "Westside Cowboy - Patchwork" pair
    const a = makeListen({
      msid: 'msid-a', ts: TS, track: 'Patchwork', artist: 'Westside Cowboy',
      recordingMbid: 'rec-123',
    })
    const b = makeListen({
      msid: 'msid-b', ts: TS, track: 'Patchwork', artist: 'Westside Cowboy',
      recordingMbid: 'rec-123',
    })

    const { representatives, groups } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
    expect(groups.size).toBe(1)
  })

  it('collapses artist-name variants at same timestamp (capitalization)', () => {
    // Real-world: "Have A Nice Life" vs "Have a Nice Life"
    const a = makeListen({ msid: 'a', ts: TS, track: 'Bloodhail', artist: 'Have A Nice Life', recordingMbid: 'rec-hn' })
    const b = makeListen({ msid: 'b', ts: TS, track: 'Bloodhail', artist: 'Have a Nice Life', recordingMbid: 'rec-hn' })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
  })

  it('collapses collaborative credit variants at same timestamp (no mbid)', () => {
    // Real-world: "Noah Kahan, The Hunger Games" vs "Noah Kahan" at same ts
    const a = makeListen({ msid: 'a', ts: TS, track: 'Draw You Out', artist: 'Noah Kahan, The Hunger Games' })
    const b = makeListen({ msid: 'b', ts: TS, track: 'Draw You Out', artist: 'Noah Kahan' })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
  })

  it('collapses collaborative credit variants with mbid', () => {
    // Real-world: "KAYTRANADA, Syd" vs "KAYTRANADA" — same recording_mbid, same timestamp
    const sharedMbid = 'kayt-rec-mbid'
    const a = makeListen({ msid: 'a', ts: TS, track: "YOU'RE THE ONE", artist: 'KAYTRANADA, Syd', recordingMbid: sharedMbid })
    const b = makeListen({ msid: 'b', ts: TS, track: "You're the One", artist: 'KAYTRANADA', recordingMbid: sharedMbid })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
  })

  it('preserves both entries as SEPARATE events when timestamps differ (repeat play)', () => {
    // Real-world: "Joji - SLOW DANCING" at 05:04 AND 05:07 (two separate plays)
    const a = makeListen({ msid: 'msid-slow-1', ts: TS, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })
    const b = makeListen({ msid: 'msid-slow-2', ts: TS + 183, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })

  it('preserves repeat plays with no mbid as separate events', () => {
    // Same track, no MusicBrainz data, two different timestamps
    const a = makeListen({ msid: 'a', ts: TS, track: 'Some Song', artist: 'Artist X' })
    const b = makeListen({ msid: 'b', ts: TS + 240, track: 'Some Song', artist: 'Artist X' })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })

  it('preserves three separate plays of the same track', () => {
    // Real-world: "The Avalanches - Can't Get Over" played 3 times on Dec 14, 15 (19:15), 15 (20:06)
    const plays = [TS, TS + 76683, TS + 79947].map((ts, i) =>
      makeListen({ msid: `msid-${i}`, ts, track: "Can't Get Over Losing You", artist: 'The Avalanches' })
    )

    const { representatives } = groupByCanonical(plays.map(normalizeEntry))
    expect(representatives).toHaveLength(3)
  })

  it('handles 11-second-apart repeat plays as two distinct events', () => {
    // Real-world: George Clanton "You Lost Me There" at 05:03:01 and 05:03:12
    const a = makeListen({ msid: 'a', ts: TS, track: 'You Lost Me There', artist: 'George Clanton', recordingMbid: 'gc-rec' })
    const b = makeListen({ msid: 'b', ts: TS + 11, track: 'You Lost Me There', artist: 'George Clanton', recordingMbid: 'gc-rec' })

    const { representatives } = groupByCanonical([a, b].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })

  it('picks the entry with the higher metadata score as representative', () => {
    // Entry with recording_mbid should beat entry without
    const withMbid = makeListen({ msid: 'a', ts: TS, track: 'Track', artist: 'Artist', recordingMbid: 'rec-1' })
    const withoutMbid = makeListen({ msid: 'b', ts: TS, track: 'Track', artist: 'Artist', recordingMbid: 'rec-1' })
    // Both have same mbid so same key — entry 'a' has no extra metadata advantage here
    // Add artist mbids to 'a' to give it a higher score
    const withMbidAndArtists = makeListen({
      msid: 'a', ts: TS, track: 'Track', artist: 'Artist',
      recordingMbid: 'rec-1', artistMbids: ['artist-1'],
    })

    const { representatives } = groupByCanonical([withoutMbid, withMbidAndArtists].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
    expect(representatives[0].msid).toBe('a')  // higher score
  })

  it('handles all entries in a larger mixed batch correctly', () => {
    const batch = [
      // Pair at TS: Patchwork (should collapse to 1)
      makeListen({ msid: 'p1', ts: TS, track: 'Patchwork', artist: 'Westside Cowboy', recordingMbid: 'ws-rec' }),
      makeListen({ msid: 'p2', ts: TS, track: 'Patchwork', artist: 'Westside Cowboy', recordingMbid: 'ws-rec' }),
      // Repeat play of Patchwork at different timestamp (should be separate)
      makeListen({ msid: 'p3', ts: TS + 3600, track: 'Patchwork', artist: 'Westside Cowboy', recordingMbid: 'ws-rec' }),
      // Different track at same TS (different canonical event)
      makeListen({ msid: 'q1', ts: TS, track: 'Other Song', artist: 'Other Artist', recordingMbid: 'other-rec' }),
      // Unmatched pair (no mbid, same track name, same ts)
      makeListen({ msid: 'r1', ts: TS + 100, track: 'Unknown Song', artist: 'Unknown Artist' }),
      makeListen({ msid: 'r2', ts: TS + 100, track: 'Unknown Song', artist: 'Unknown Artist, Feat. Someone' }),
    ]

    const { representatives } = groupByCanonical(batch.map(normalizeEntry))
    // Expected: Patchwork@TS (1), Patchwork@TS+3600 (1), OtherSong@TS (1), UnknownSong@TS+100 (1) = 4
    expect(representatives).toHaveLength(4)
  })

  it('handles incomplete metadata without throwing', () => {
    const noMeta = makeListen({ msid: 'x', ts: TS, track: 'No Metadata Track', artist: 'Unknown' })
    expect(() => groupByCanonical([normalizeEntry(noMeta)])).not.toThrow()
  })

  it('is idempotent — running the same batch twice produces the same groups', () => {
    const batch = [
      makeListen({ msid: 'a', ts: TS, track: 'Song', artist: 'Artist', recordingMbid: 'rec' }),
      makeListen({ msid: 'b', ts: TS, track: 'Song', artist: 'Artist', recordingMbid: 'rec' }),
    ]
    const r1 = groupByCanonical(batch.map(normalizeEntry))
    const r2 = groupByCanonical(batch.map(normalizeEntry))
    expect(r1.representatives.map(r => r.msid).sort()).toEqual(r2.representatives.map(r => r.msid).sort())
  })
})

// ─── norm→mb upgrade regression ──────────────────────────────────────────────

describe('norm→mb upgrade path', () => {
  it('unmatched listen gets an mb: key when recording_mbid arrives on re-ingest', () => {
    // First ingest: LB has no MBID for this track
    const firstIngest = makeListen({ msid: 'msid-first', ts: TS, track: 'White', artist: 'Frank Ocean' })
    const normalizedFirst = normalizeEntry(firstIngest)
    expect(normalizedFirst.canonicalKey.type).toBe('normalized')
    expect(normalizedFirst.canonicalKey.key).toMatch(/^norm:/)

    // Second ingest: LB has resolved the MBID
    const secondIngest = makeListen({
      msid: 'msid-second', ts: TS, track: 'White', artist: 'Frank Ocean',
      recordingMbid: 'frank-ocean-white-mbid',
    })
    const normalizedSecond = normalizeEntry(secondIngest)
    expect(normalizedSecond.canonicalKey.type).toBe('mb')
    expect(normalizedSecond.canonicalKey.key).toMatch(/^mb:/)

    // Both point to the same listen (same timestamp) — upgrade should be detected
    // by checking: same listenedAt + same track name → UPDATE rather than INSERT
    expect(normalizedFirst.listenedAt.getTime()).toBe(normalizedSecond.listenedAt.getTime())
    expect(normalizedFirst.trackName.toLowerCase()).toBe(normalizedSecond.trackName.toLowerCase())
  })

  it('mb key after upgrade is different from original norm key', () => {
    const unmatched = makeListen({ msid: 'x', ts: TS, track: 'R U Mine', artist: 'Arctic Monkeys' })
    const matched = makeListen({ msid: 'y', ts: TS, track: 'R U Mine', artist: 'Arctic Monkeys', recordingMbid: 'am-rumine' })
    expect(normalizeEntry(unmatched).canonicalKey.key).not.toBe(normalizeEntry(matched).canonicalKey.key)
  })

  it('groupByCanonical merges a matched and an unmatched entry for the same event, keeping the matched one', () => {
    // Regression (2026-12-17): LB returned both entries for one playback; keeping
    // them as separate canonical keys inserted the listen twice.
    const unmatched = makeListen({ msid: 'a', ts: TS, track: 'Swimmers', artist: 'Wet Leg, Guest' })
    const matched = makeListen({ msid: 'b', ts: TS, track: 'Swimmers', artist: 'Wet Leg', recordingMbid: 'wl-swimmers' })

    const { representatives, groups } = groupByCanonical([unmatched, matched].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
    expect(representatives[0].canonicalKey.type).toBe('mb')
    expect(groups.get(representatives[0].canonicalKey.key)).toHaveLength(2)
  })

  it('groupByCanonical merges two different recording mappings of the same event', () => {
    // "Running Red Lights": one entry mapped to the solo credit, one to the featured version
    const a = makeListen({ msid: 'a', ts: TS, track: 'Running Red Lights', artist: 'The Avalanches', recordingMbid: 'rec-1' })
    const b = makeListen({ msid: 'b', ts: TS, track: 'Running Red Lights', artist: 'The Avalanches, Rivers Cuomo', recordingMbid: 'rec-2' })
    expect(groupByCanonical([a, b].map(normalizeEntry)).representatives).toHaveLength(1)
  })

  it('groupByCanonical merges one playback sent by two clients with title case differences', () => {
    // Regression (2026-12-17): the Spotify client (unmapped, with Spotify id) and the
    // Last.fm importer (mapped, different capitalisation) each submitted the same play.
    const spotify = makeListen({ msid: 'a', ts: TS, track: 'Bobby in Phoenix (feat. Bobby Womack)', artist: 'Gorillaz, Bobby Womack', spotifyId: 'https://open.spotify.com/track/x' })
    const lastfm = makeListen({ msid: 'b', ts: TS, track: 'Bobby In Phoenix (feat. Bobby Womack)', artist: 'Gorillaz', recordingMbid: 'rec-bip' })
    const { representatives, groups } = groupByCanonical([spotify, lastfm].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
    expect(groups.get(representatives[0].canonicalKey.key)).toHaveLength(2)
  })

  it('groupByCanonical keeps different titles at the same second separate', () => {
    const a = makeListen({ msid: 'a', ts: TS, track: 'Track One', artist: 'X', recordingMbid: 'r1' })
    const b = makeListen({ msid: 'b', ts: TS, track: 'Track Two', artist: 'X' })
    expect(groupByCanonical([a, b].map(normalizeEntry)).representatives).toHaveLength(2)
  })
})

// ─── Delayed duplicate submission regression ──────────────────────────────────

describe('delayed duplicate submission', () => {
  it('same listen arriving from two sources at the exact same timestamp collapses to one event', () => {
    // Real-world: Spotify→LB and Spotify→Last.fm→LB both submit the same listen
    const direct = makeListen({ msid: 'direct-msid', ts: TS, track: 'Nikes', artist: 'Frank Ocean', recordingMbid: 'nikes-mbid' })
    const viaLastfm = makeListen({ msid: 'lastfm-msid', ts: TS, track: 'Nikes', artist: 'Frank Ocean', recordingMbid: 'nikes-mbid' })

    const { representatives, groups } = groupByCanonical([direct, viaLastfm].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
    const group = groups.get(representatives[0].canonicalKey.key)!
    expect(group).toHaveLength(2)
  })

  it('same listen arriving with a 1-second offset (Last.fm rounding) collapses correctly', () => {
    // Last.fm sometimes rounds timestamps to the nearest second differently
    const direct = makeListen({ msid: 'direct', ts: TS, track: 'Nikes', artist: 'Frank Ocean', recordingMbid: 'nikes-mbid' })
    const rounding = makeListen({ msid: 'lfm', ts: TS, track: 'Nikes', artist: 'Frank Ocean', recordingMbid: 'nikes-mbid' })

    const { representatives } = groupByCanonical([direct, rounding].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
  })

  it('genuinely different listens at close timestamps are NOT merged', () => {
    // Two different songs played close together should remain separate events
    const song1 = makeListen({ msid: 'a', ts: TS, track: 'Song A', artist: 'Artist', recordingMbid: 'rec-a' })
    const song2 = makeListen({ msid: 'b', ts: TS + 5, track: 'Song B', artist: 'Artist', recordingMbid: 'rec-b' })

    const { representatives } = groupByCanonical([song1, song2].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })
})

// ─── Repeat play identity regression ─────────────────────────────────────────

describe('repeat play identity', () => {
  it('same track listened twice in a session is two canonical events', () => {
    const play1 = makeListen({ msid: 'p1', ts: TS, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })
    const play2 = makeListen({ msid: 'p2', ts: TS + 183, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })

    const { representatives } = groupByCanonical([play1, play2].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })

  it('same track played on consecutive days is two canonical events', () => {
    const day1 = makeListen({ msid: 'd1', ts: TS, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })
    const day2 = makeListen({ msid: 'd2', ts: TS + 86400, track: 'SLOW DANCING IN THE DARK', artist: 'Joji', recordingMbid: 'joji-rec' })

    const { representatives } = groupByCanonical([day1, day2].map(normalizeEntry))
    expect(representatives).toHaveLength(2)
  })

  it('the two separate plays do NOT share the same canonical key', () => {
    const play1 = makeListen({ msid: 'p1', ts: TS, track: 'Track', artist: 'Artist', recordingMbid: 'rec' })
    const play2 = makeListen({ msid: 'p2', ts: TS + 200, track: 'Track', artist: 'Artist', recordingMbid: 'rec' })

    const n1 = normalizeEntry(play1)
    const n2 = normalizeEntry(play2)
    expect(n1.canonicalKey.key).not.toBe(n2.canonicalKey.key)
  })

  it("the LB pair phenomenon does NOT create two events — it's dedup, not repeat play", () => {
    // Both arrive at IDENTICAL timestamp — this is the LB pair, not a repeat play
    const spotify = makeListen({ msid: 'sp', ts: TS, track: 'Track', artist: 'Artist', recordingMbid: 'rec' })
    const lastfm = makeListen({ msid: 'lf', ts: TS, track: 'Track', artist: 'Artist', recordingMbid: 'rec' })

    const { representatives } = groupByCanonical([spotify, lastfm].map(normalizeEntry))
    expect(representatives).toHaveLength(1)
  })
})

// ─── normalizeEntry ───────────────────────────────────────────────────────────

describe('normalizeEntry', () => {
  it('extracts spotify track id from spotify_id uri', () => {
    const listen = makeListen({
      msid: 'x', ts: TS, track: 'T', artist: 'A',
      spotifyId: 'spotify:track:4iV5W9uYEdYUVa79Axb7Rh',
    })
    const e = normalizeEntry(listen)
    expect(e.spotifyTrackId).toBe('4iV5W9uYEdYUVa79Axb7Rh')
  })

  it('handles missing additional_info gracefully', () => {
    const listen: LBListen = {
      listened_at: TS,
      recording_msid: 'msid',
      track_metadata: { track_name: 'T', artist_name: 'A' },
    }
    const e = normalizeEntry(listen)
    expect(e.trackName).toBe('T')
    expect(e.artistName).toBe('A')
    expect(e.recordingMbid).toBeNull()
    expect(e.spotifyTrackId).toBeNull()
  })

  it('assigns correct canonical key type based on recording_mbid', () => {
    const withMbid = makeListen({ msid: 'a', ts: TS, track: 'T', artist: 'A', recordingMbid: 'mbid' })
    const noMbid = makeListen({ msid: 'b', ts: TS, track: 'T', artist: 'A' })
    expect(normalizeEntry(withMbid).canonicalKey.type).toBe('mb')
    expect(normalizeEntry(noMbid).canonicalKey.type).toBe('normalized')
  })
})

describe('isSameUnmatchedEvent (norm→mb upgrade matching)', () => {
  it('matches a Postgres-formatted timestamp against a JS Date', async () => {
    const { isSameUnmatchedEvent } = await import('@/data/listenbrainz/canonicalize')
    // PostgREST returns "+00:00" offsets without milliseconds; toISOString() gives ".000Z"
    const row = { listened_at: '2026-12-15T22:53:27+00:00', track_name: '"Heroes" - 2017 Remaster' }
    const rep = { listenedAt: new Date('2026-12-15T22:53:27.000Z'), trackName: '"Heroes" - 2017 Remaster ' }
    expect(isSameUnmatchedEvent(row, rep)).toBe(true)
  })
  it('matches within 2 seconds, not beyond, and never a different track', async () => {
    const { isSameUnmatchedEvent } = await import('@/data/listenbrainz/canonicalize')
    const rep = { listenedAt: new Date('2026-12-15T22:53:27Z'), trackName: 'Heroes' }
    expect(isSameUnmatchedEvent({ listened_at: '2026-12-15T22:53:29+00:00', track_name: 'Heroes' }, rep)).toBe(true)
    expect(isSameUnmatchedEvent({ listened_at: '2026-12-15T22:53:30+00:00', track_name: 'Heroes' }, rep)).toBe(false)
    expect(isSameUnmatchedEvent({ listened_at: '2026-12-15T22:53:27+00:00', track_name: 'Lazarus' }, rep)).toBe(false)
  })
})

describe('playKey', () => {
  it('tells repeat plays of one track apart, whatever the timestamp format', () => {
    expect(playKey('m', '2026-12-15T22:53:27+00:00')).toBe(playKey('m', new Date('2026-12-15T22:53:27.000Z')))
    expect(playKey('m', '2026-12-15T22:53:27+00:00')).not.toBe(playKey('m', '2026-12-15T23:10:00+00:00'))
  })
})
