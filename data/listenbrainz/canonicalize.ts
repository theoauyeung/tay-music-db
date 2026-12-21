/**
 * Canonical event deduplication for ListenBrainz raw entries.
 *
 * Problem: LB returns multiple entries per listen event because:
 *   1. Last.fm import can submit the same scrobble under slightly different
 *      metadata strings, generating different MessyBrainz MSIDs.
 *   2. Collaborative track credits vary between entries (e.g. "Gorillaz" vs
 *      "Gorillaz, Bobby Womack") at the exact same timestamp.
 *   3. Capitalization differences ("Have A Nice Life" vs "Have a Nice Life").
 *
 * Canonical key strategy:
 *   • When recording_mbid is known: (listened_at_unix, recording_mbid)
 *     → Two entries with the same MusicBrainz recording at the same second
 *       are the same listen event, regardless of MSID or artist string.
 *   • When recording_mbid is absent: (listened_at_unix, lower(track_name))
 *     → Same track title at the same second = same event. The primary artist
 *       is intentionally NOT included because collaborative credit strings
 *       vary ("Noah Kahan, The Hunger Games" vs "Noah Kahan").
 *
 * This key is deterministic and stable — metadata updates cannot create
 * duplicate canonical events.
 */

import type { LBListen } from './types'

export interface CanonicalKey {
  key: string
  type: 'mb' | 'normalized'
}

export interface NormalizedEntry {
  msid: string
  listenedAt: Date
  trackName: string
  artistName: string
  recordingMbid: string | null
  releaseGroupMbid: string | null
  releaseMbid: string | null
  artistMbid: string | null
  spotifyTrackId: string | null
  rawPayload: LBListen
  canonicalKey: CanonicalKey
  /** Higher score = prefer this entry when two entries share a canonical key */
  metadataScore: number
}

export function getCanonicalKey(
  listenedAtUnix: number,
  recordingMbid: string | null,
  trackName: string
): CanonicalKey {
  if (recordingMbid) {
    return {
      key: `mb:${listenedAtUnix}:${recordingMbid}`,
      type: 'mb',
    }
  }
  return {
    key: `norm:${listenedAtUnix}:${trackName.toLowerCase().trim()}`,
    type: 'normalized',
  }
}

/**
 * Two submissions with the same title that ended at most this many seconds apart
 * are one playback. The two connections normally agree to the second; this
 * absorbs a clock or rounding difference between them. A real repeat cannot end
 * within 2 seconds of the previous play of the same song.
 */
export const EVENT_TOLERANCE_S = 2

const foldTitle = (t: string) => t.toLowerCase().trim()

/** Same playback: same (case-folded) title, end times within EVENT_TOLERANCE_S. */
export function isSameEvent(
  a: { listenedAt: Date; trackName: string },
  b: { listenedAt: Date; trackName: string },
): boolean {
  return foldTitle(a.trackName) === foldTitle(b.trackName) &&
    Math.abs(a.listenedAt.getTime() - b.listenedAt.getTime()) <= EVENT_TOLERANCE_S * 1000
}

/**
 * True when a stored listen row is the same playback as a new representative.
 * Timestamps are compared as instants: PostgREST returns
 * "2026-12-15T22:53:27+00:00" while Date#toISOString() gives
 * "2026-12-15T22:53:27.000Z", so a string compare never matches. That mismatch
 * used to turn every norm→mb upgrade into a duplicate insert.
 */
export function isSameUnmatchedEvent(
  row: { listened_at: string; track_name: string },
  rep: { listenedAt: Date; trackName: string }
): boolean {
  return isSameEvent({ listenedAt: new Date(row.listened_at), trackName: row.track_name }, rep)
}

/**
 * Index of stored plays for matching by playback: same title, end within
 * EVENT_TOLERANCE_S. `take` claims the nearest unclaimed play, so each stored
 * play stands for one playback only.
 */
export class EventIndex<T> {
  private byTitle = new Map<string, Array<{ at: number; item: T; used: boolean }>>()
  constructor(items: T[], of: (item: T) => { listenedAt: Date; trackName: string }) {
    for (const item of items) {
      const e = of(item)
      const list = this.byTitle.get(foldTitle(e.trackName)) ?? []
      list.push({ at: e.listenedAt.getTime(), item, used: false })
      this.byTitle.set(foldTitle(e.trackName), list)
    }
  }
  take(e: { listenedAt: Date; trackName: string }): T | null {
    const t = e.listenedAt.getTime()
    let best: { at: number; item: T; used: boolean } | null = null
    for (const c of this.byTitle.get(foldTitle(e.trackName)) ?? []) {
      const d = Math.abs(c.at - t)
      if (!c.used && d <= EVENT_TOLERANCE_S * 1000 && (!best || d < Math.abs(best.at - t))) best = c
    }
    if (!best) return null
    best.used = true
    return best.item
  }
}

/**
 * One play of one submission. The MSID alone identifies a track, not a play:
 * keying by it gave every repeat play's links and credits to the latest one.
 */
export function playKey(msid: string, listenedAt: string | Date): string {
  return `${msid}|${Math.floor(new Date(listenedAt).getTime() / 1000)}`
}

export function extractSpotifyId(uri?: string): string | null {
  if (!uri) return null
  // Handle spotify:track:ID URI format
  const parts = uri.split(':')
  if (parts.length === 3 && parts[1] === 'track') return parts[2]
  // Handle https://open.spotify.com/{type}/ID URL format
  const urlMatch = uri.match(/open\.spotify\.com\/[^/]+\/([A-Za-z0-9]+)/)
  if (urlMatch) return urlMatch[1]
  return null
}

/**
 * Score an entry by metadata completeness — higher = more information.
 * When two entries share a canonical key, we keep the higher-scored one
 * as the representative in the listens table.
 */
function scoreEntry(listen: LBListen): number {
  const mm = listen.track_metadata.mbid_mapping ?? {}
  const info = listen.track_metadata.additional_info ?? {}
  let score = 0
  if (mm.recording_mbid) score += 10
  if (mm.release_group_mbid) score += 5
  if (mm.artist_mbids?.length) score += mm.artist_mbids.length * 2
  if (mm.artists?.length) score += mm.artists.length * 3
  if (info.spotify_id) score += 1
  return score
}

export function normalizeEntry(listen: LBListen): NormalizedEntry {
  const mm = listen.track_metadata.mbid_mapping ?? {}
  const info = listen.track_metadata.additional_info ?? {}

  const recordingMbid = mm.recording_mbid ?? (info.recording_mbid as string | undefined) ?? null
  const releaseGroupMbid = mm.release_group_mbid ?? (info.release_group_mbid as string | undefined) ?? null
  const releaseMbid = mm.release_mbid ?? (info.release_mbid as string | undefined) ?? null
  const artistMbids = mm.artist_mbids ?? (info.artist_mbids as string[] | undefined) ?? []
  const artistMbid = artistMbids[0] ?? null

  return {
    msid: listen.recording_msid,
    listenedAt: new Date(listen.listened_at * 1000),
    trackName: listen.track_metadata.track_name,
    artistName: listen.track_metadata.artist_name,
    recordingMbid: recordingMbid ?? null,
    releaseGroupMbid: releaseGroupMbid ?? null,
    releaseMbid: releaseMbid ?? null,
    artistMbid: artistMbid ?? null,
    spotifyTrackId: extractSpotifyId(info.spotify_id as string | undefined),
    rawPayload: listen,
    canonicalKey: getCanonicalKey(listen.listened_at, recordingMbid ?? null, listen.track_metadata.track_name),
    metadataScore: scoreEntry(listen),
  }
}

/**
 * Given a list of normalized entries (possibly containing multiple LB entries
 * for the same canonical event), return one representative entry per canonical
 * event — preferring the entry with the highest metadata score.
 *
 * Also returns the full list of raw entries grouped by canonical key, so
 * callers can store all raw payloads and link them to the canonical event.
 */
export function groupByCanonical(entries: NormalizedEntry[]): {
  representatives: NormalizedEntry[]
  groups: Map<string, NormalizedEntry[]>
} {
  // Group by EVENT (title + end time), not by canonical key: one playback cannot
  // end twice with the same title, yet LB may return it as several entries that
  // differ in mapping state (one MB-matched, one not), in recording MBID (credit
  // variants) or, between the two connections, by a second or two. Keying
  // groups on the canonical key split those into duplicate listens.
  // A group starts at its earliest entry and takes every entry with the same
  // title ending within EVENT_TOLERANCE_S of it.
  const byEvent: NormalizedEntry[][] = []
  const sorted = [...entries].sort((a, b) =>
    a.listenedAt.getTime() - b.listenedAt.getTime() || (a.msid < b.msid ? -1 : a.msid > b.msid ? 1 : 0))
  const open = new Map<string, NormalizedEntry[]>() // title → its latest group
  for (const entry of sorted) {
    const title = foldTitle(entry.trackName)
    const group = open.get(title)
    if (group && isSameEvent(group[0], entry)) { group.push(entry); continue }
    const fresh = [entry]
    byEvent.push(fresh)
    open.set(title, fresh)
  }

  const representatives: NormalizedEntry[] = []
  const groups = new Map<string, NormalizedEntry[]>()
  for (const group of byEvent) {
    // Pick the entry with the best metadata score (MB-matched scores highest).
    // Tie-break on MSID string for determinism.
    const best = group.reduce((a, b) =>
      b.metadataScore > a.metadataScore ? b :
      b.metadataScore === a.metadataScore && b.msid > a.msid ? b : a
    )
    representatives.push(best)
    groups.set(best.canonicalKey.key, group)
  }

  return { representatives, groups }
}

/**
 * Extract enrichment job candidates from a normalized entry.
 * Returns entity_type + entity_id pairs that should be enqueued.
 */
export function extractEnrichmentTargets(entry: NormalizedEntry): Array<{
  entityType: 'recording' | 'artist' | 'album'
  entityId: string
  priority: number
}> {
  const targets: Array<{ entityType: 'recording' | 'artist' | 'album'; entityId: string; priority: number }> = []

  if (entry.recordingMbid) {
    targets.push({ entityType: 'recording', entityId: entry.recordingMbid, priority: 30 })
  }
  if (entry.artistMbid) {
    targets.push({ entityType: 'artist', entityId: entry.artistMbid, priority: 20 })
  }
  if (entry.releaseGroupMbid) {
    targets.push({ entityType: 'album', entityId: entry.releaseGroupMbid, priority: 40 })
  }

  return targets
}
