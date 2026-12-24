/**
 * Canonical ingestion module — the single entry point for importing LB listens.
 *
 * Separation of concerns:
 *   ingest.ts   → fetch, store raw entries, canonicalize, enqueue enrichment
 *   sync.ts     → cursor management, pagination, retry logic
 *   enrichment  → independent process, reads enrichment_jobs queue
 *
 * Ingestion never waits for or depends on metadata enrichment.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { normalizeEntry, groupByCanonical, extractEnrichmentTargets, playKey, EventIndex, EVENT_TOLERANCE_S } from './canonicalize'
import { fetchAll } from '@/data/database/fetch-all'
import { matchStreams, type StoredPlay } from '@/data/spotify/history'
import { mergeListenAttribution, type StoredAttribution } from './attribution'
import { loadAlbumRules } from '@/data/musicbrainz/file-albums'
import type { LBListen } from './types'
import type { Json } from '@/data/database/types'

/** A play matched to an imported Spotify history keeps its measured time when it is fetched again. */
function keepMeasured(incoming: Json, stored: unknown): Json {
  const measured = (stored as { spotify_history?: Json } | null)?.spotify_history
  return measured ? { ...(incoming as Record<string, Json>), spotify_history: measured } : incoming
}

export interface IngestBatchResult {
  rawEntriesUpserted: number
  /** Plays that were not stored before. */
  canonicalEventsCreated: number
  /** Stored plays fetched again, as in the 7-day overlap of every sync. */
  canonicalEventsUpdated: number
  enrichmentJobsEnqueued: number
  errors: string[]
}

/**
 * Ingest a batch of raw LB listen payloads.
 *
 * Steps:
 *   1. Normalize each LB entry (extract fields, compute canonical key, score)
 *   2. Upsert ALL entries to lb_raw_entries (preserves every source payload)
 *   3. Group by canonical key; pick best representative per group
 *   4. Upsert canonical events to listens (create or improve existing), each
 *      filed under the album the rules choose (data/musicbrainz/album-choice.ts)
 *   5. Link lb_raw_entries.listen_id → canonical event
 *   6. Enqueue enrichment jobs for new entities
 *
 * Artist credits are not stored per listen: statistics work them out from the
 * raw payload and MusicBrainz recording credits (analytics/site/attribution.ts).
 *
 * This function is idempotent: re-running with the same batch is safe.
 */
export async function ingestBatch(
  db: SupabaseClient,
  listens: LBListen[]
): Promise<IngestBatchResult> {
  const result: IngestBatchResult = {
    rawEntriesUpserted: 0,
    canonicalEventsCreated: 0,
    canonicalEventsUpdated: 0,
    enrichmentJobsEnqueued: 0,
    errors: [],
  }

  if (listens.length === 0) return result

  // ── Step 1: Normalize ──────────────────────────────────────────────────────
  const normalized = listens.map(normalizeEntry)

  // ── Step 2: Upsert ALL raw entries ────────────────────────────────────────
  const rawRows = normalized.map(e => ({
    recording_msid: e.msid,
    listened_at: e.listenedAt.toISOString(),
    raw_payload: e.rawPayload as unknown as Json,
    track_name: e.trackName,
    artist_name: e.artistName,
    recording_mbid: e.recordingMbid ?? null,
  }))

  const { error: rawError } = await db
    .from('lb_raw_entries')
    .upsert(rawRows, { onConflict: 'recording_msid,listened_at', ignoreDuplicates: false })

  if (rawError) {
    result.errors.push(`lb_raw_entries upsert: ${rawError.message}`)
    return result
  }
  result.rawEntriesUpserted = rawRows.length

  // ── Step 3: Group by canonical key ────────────────────────────────────────
  const { representatives, groups } = groupByCanonical(normalized)

  // ── Step 4: Upsert canonical events ───────────────────────────────────────
  const mbReps = representatives.filter(r => r.canonicalKey.type === 'mb')
  const normReps = representatives.filter(r => r.canonicalKey.type === 'normalized')

  type Rep = typeof representatives[0]
  // Extract spotify_album_id — URL format: https://open.spotify.com/album/ID
  const spotifyAlbumOf = (r: Rep): string | null => {
    const raw = r.rawPayload.track_metadata.additional_info?.spotify_album_id as string | undefined
    return raw ? (raw.match(/open\.spotify\.com\/album\/([A-Za-z0-9]+)/)?.[1] ?? raw) : null
  }
  const rules = await loadAlbumRules(db, representatives.map(spotifyAlbumOf).filter((x): x is string => !!x))
  const albumOf = (r: Rep) => rules.choose({
    artist_name: r.artistName,
    album_name: (r.rawPayload.track_metadata.release_name ?? null) as string | null,
    spotify_album_id: spotifyAlbumOf(r),
    release_group_mbid: r.releaseGroupMbid ?? null,
  })

  const toListenRow = (r: Rep) => {
    const info = r.rawPayload.track_metadata.additional_info ?? {}
    const spotifyAlbumId = spotifyAlbumOf(r)
    const album = albumOf(r)

    // Last.fm sends a real MB release MBID via lastfm_release_mbid
    const lastfmReleaseMbid = (info.lastfm_release_mbid as string | undefined) ?? null
    const durationMs = (info.duration_ms as number | undefined) ?? null

    // Attribution confidence at ingest time
    const attributionConfidence: 'exact' | 'inferred' | 'unresolved' =
      album.chosen_by === 'spotify' && album.release_mbid_specific ? 'exact'
      : spotifyAlbumId ? 'inferred'
      : lastfmReleaseMbid ? 'inferred'
      : 'unresolved'

    return {
      listenbrainz_id: r.msid,
      listened_at: r.listenedAt.toISOString(),
      track_name: r.trackName,
      artist_name: r.artistName,
      album_name: (r.rawPayload.track_metadata.release_name ?? null) as string | null,
      recording_mbid: r.recordingMbid ?? null,
      release_mbid: r.releaseMbid ?? lastfmReleaseMbid ?? null,
      release_group_mbid: album.release_group_mbid,
      ...(album.chosen_by === 'spotify' ? { release_mbid_specific: album.release_mbid_specific } : {}),
      artist_mbid: r.artistMbid ?? null,
      spotify_track_id: r.spotifyTrackId,
      spotify_album_id: spotifyAlbumId,
      duration_ms: durationMs,
      attribution_confidence: attributionConfidence,
      canonical_key: r.canonicalKey.key,
      source: 'listenbrainz' as const,
      raw_data: r.rawPayload as unknown as Json,
    }
  }

  // ── Step 4a: Reconcile with events already stored under another key ───────
  // The same playback (same title, end within EVENT_TOLERANCE_S) may already be
  // stored under a different canonical key: unmatched (norm:) before LB mapped
  // it, a different recording MBID, or a second off when the other connection
  // delivered it on an earlier run. Never insert a second listen for it:
  //   • stored unmatched, incoming matched → upgrade the stored row in place
  //   • anything else → keep the stored row; link the incoming raw entries to it
  const upgradedIds = new Set<string>()
  const absorbed = new Map<string, string>() // incoming canonical key → stored listen id
  if (representatives.length > 0) {
    const times = representatives.map(r => r.listenedAt.getTime())
    const pad = EVENT_TOLERANCE_S * 1000
    const stored = await fetchAll<{ id: string; listened_at: string; track_name: string; canonical_key: string; raw_data: Json }>(() => db
      .from('listens')
      .select('id, listened_at, track_name, canonical_key, raw_data')
      .gte('listened_at', new Date(Math.min(...times) - pad).toISOString())
      .lte('listened_at', new Date(Math.max(...times) + pad).toISOString())
      .order('listened_at').order('id'))

    // A rep whose own key is stored is updated in step 4b. Rows stored under a
    // key of this batch belong to that rep, so they are not candidates for others.
    const batchKeys = new Set(representatives.map(r => r.canonicalKey.key))
    const storedKeys = new Set(stored.map(r => r.canonical_key))
    const candidates = new EventIndex(stored.filter(r => !batchKeys.has(r.canonical_key)),
      r => ({ listenedAt: new Date(r.listened_at), trackName: r.track_name }))

    for (const rep of representatives) {
      if (storedKeys.has(rep.canonicalKey.key)) continue
      const match = candidates.take(rep)
      if (!match) continue
      if (match.canonical_key.startsWith('norm:') && rep.canonicalKey.type === 'mb') {
        await db.from('listens').update({
          recording_mbid: rep.recordingMbid,
          release_mbid: rep.releaseMbid ?? null,
          release_group_mbid: albumOf(rep).release_group_mbid,
          artist_mbid: rep.artistMbid ?? null,
          canonical_key: rep.canonicalKey.key,
          listenbrainz_id: rep.msid,
          listened_at: rep.listenedAt.toISOString(), // the key's second, so step 5 finds the row
          raw_data: keepMeasured(rep.rawPayload as unknown as Json, match.raw_data),
        }).eq('id', match.id)
        upgradedIds.add(rep.canonicalKey.key)
        result.canonicalEventsUpdated++
      } else {
        absorbed.set(rep.canonicalKey.key, match.id)
      }
    }
  }

  // A late submission may be a play the Spotify history import already added.
  if (representatives.length > 0) {
    const times = representatives.map(r => r.listenedAt.getTime())
    const history = await fetchAll<{ id: string; listened_at: string; track_name: string; spotify_track_id: string | null; duration_ms: number | null }>(() => db.from('listens')
      .select('id, listened_at, track_name, spotify_track_id, duration_ms')
      .eq('source', 'spotify_history')
      .gte('listened_at', new Date(Math.min(...times) - 60_000).toISOString())
      .lte('listened_at', new Date(Math.max(...times) + 3_600_000).toISOString())
      .order('listened_at').order('id'))
    if (history.length > 0) {
      const open = representatives.filter(r => !upgradedIds.has(r.canonicalKey.key) && !absorbed.has(r.canonicalKey.key))
      const known = new Set<string>()
      for (let i = 0; i < open.length; i += 100) {
        const { data } = await db.from('listens').select('canonical_key').in('canonical_key', open.slice(i, i + 100).map(r => r.canonicalKey.key))
        for (const k of data ?? []) known.add(k.canonical_key)
      }
      const fresh = open.filter(r => !known.has(r.canonicalKey.key))
      const plays: StoredPlay[] = fresh.map(r => ({ id: r.canonicalKey.key, listened_at: r.listenedAt.toISOString(), track_name: r.trackName, spotify_track_id: r.spotifyTrackId }))
      const streams = history.map(h => ({ ts: h.listened_at, ms: h.duration_ms ?? 0, track: h.track_name, trackId: h.spotify_track_id }))
      for (const [i, p] of matchStreams(streams, plays)) absorbed.set(p.id, history[i].id)
    }
  }

  // ── Step 4b: Upsert remaining canonical events ────────────────────────────
  const allReps = [...mbReps, ...normReps].filter(r =>
    !upgradedIds.has(r.canonicalKey.key) && !absorbed.has(r.canonicalKey.key))
  if (allReps.length > 0) {
    // Re-fetched listens must not downgrade attribution verified since ingest.
    const keys = allReps.map(r => r.canonicalKey.key)
    const storedByKey = new Map<string, StoredAttribution & { raw_data: Json }>()
    for (let i = 0; i < keys.length; i += 100) {
      const { data: stored } = await db
        .from('listens')
        .select('canonical_key, attribution_confidence, release_mbid_specific, spotify_album_id, release_mbid, duration_ms, release_group_mbid, raw_data')
        .in('canonical_key', keys.slice(i, i + 100))
      for (const s of stored ?? []) storedByKey.set(s.canonical_key, s as StoredAttribution & { release_group_mbid: string | null; raw_data: Json })
    }
    const rows = allReps.map(r => {
      const row = toListenRow(r)
      const stored = storedByKey.get(row.canonical_key) as (StoredAttribution & { release_group_mbid: string | null; raw_data: Json }) | undefined
      const merged = mergeListenAttribution(stored ?? null, {
        attribution_confidence: row.attribution_confidence,
        spotify_album_id: row.spotify_album_id,
        release_mbid: row.release_mbid,
        duration_ms: row.duration_ms,
      })
      // An album link found later (album-link retry, enrichment) must survive
      // a re-fetch whose payload has no release group of its own.
      const release_group_mbid = row.release_group_mbid ?? stored?.release_group_mbid ?? null
      return { ...row, ...merged, release_group_mbid, raw_data: keepMeasured(row.raw_data, stored?.raw_data) }
    })
    // Rows that set release_mbid_specific and rows that don't must be sent
    // separately: PostgREST upserts one column set per request.
    const clearing = rows.filter(r => 'release_mbid_specific' in r)
    const plain = rows.filter(r => !('release_mbid_specific' in r))
    const errors: string[] = []
    for (const batch of [plain, clearing]) {
      if (batch.length === 0) continue
      const { error } = await db.from('listens').upsert(batch, { onConflict: 'canonical_key', ignoreDuplicates: false })
      if (error) errors.push(error.message)
    }
    if (errors.length) result.errors.push(`listens upsert: ${errors.join('; ')}`)
    else {
      const again = keys.filter(k => storedByKey.has(k)).length
      result.canonicalEventsCreated += keys.length - again
      result.canonicalEventsUpdated += again
    }
  }

  // ── Step 5: Link raw entries → canonical events ───────────────────────────
  // Fetch the just-upserted canonical events by their MSIDs or (listened_at, recording_mbid)
  const allMsids = representatives.map(r => r.msid)
  const { data: canonicalRows } = await db
    .from('listens')
    .select('id, listenbrainz_id, listened_at, recording_mbid')
    .in('listenbrainz_id', allMsids)

  if ((canonicalRows && canonicalRows.length > 0) || absorbed.size > 0) {
    // Build map from canonical event's representative MSID → canonical id
    const msidToId: Record<string, string> = {}
    for (const row of canonicalRows ?? []) {
      if (row.listenbrainz_id) msidToId[playKey(row.listenbrainz_id, row.listened_at)] = row.id
    }

    // For each canonical key group, link ALL raw entries to the canonical event
    for (const [canonicalKeyStr, group] of groups) {
      const rep = representatives.find(r => r.canonicalKey.key === canonicalKeyStr)
      if (!rep) continue
      const listenId = absorbed.get(canonicalKeyStr) ?? msidToId[playKey(rep.msid, rep.listenedAt)]
      if (!listenId) continue

      for (const entry of group) {
        await db
          .from('lb_raw_entries')
          .update({ listen_id: listenId })
          .eq('recording_msid', entry.msid)
          .eq('listened_at', entry.listenedAt.toISOString())
      }
    }
  }

  // ── Step 6: Enqueue enrichment jobs ───────────────────────────────────────
  const jobRows: Array<{
    entity_type: string
    entity_id: string
    priority: number
    status: string
    next_retry_at: string
  }> = []
  const seen = new Set<string>()

  for (const rep of representatives) {
    for (const target of extractEnrichmentTargets(rep)) {
      const jobKey = `${target.entityType}:${target.entityId}`
      if (seen.has(jobKey)) continue
      seen.add(jobKey)
      jobRows.push({
        entity_type: target.entityType,
        entity_id: target.entityId,
        priority: target.priority,
        status: 'pending',
        next_retry_at: new Date().toISOString(),
      })
    }
  }

  if (jobRows.length > 0) {
    const { error } = await db
      .from('enrichment_jobs')
      .upsert(jobRows, { onConflict: 'entity_type,entity_id', ignoreDuplicates: true })
    if (!error) result.enrichmentJobsEnqueued = jobRows.length
  }

  return result
}

/**
 * Create a Supabase client using service role key.
 * For use in standalone worker scripts that run outside Next.js.
 */
export function createWorkerClient(supabaseUrl: string, serviceKey: string) {
  return createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
