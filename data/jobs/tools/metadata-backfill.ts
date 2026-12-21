#!/usr/bin/env node
/**
 * One-time idempotent metadata backfill.
 * Usage: npx tsx data/jobs/tools/metadata-backfill.ts
 *
 * Env required: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */

import { readFileSync } from 'fs'

try {
  const env = readFileSync('.env.local', 'utf8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([^#=]+)=(.*)$/)
    if (m) process.env[m[1].trim()] ??= m[2].trim()
  }
} catch { /* env already set */ }

import { createWorkerClient } from '@/data/listenbrainz/ingest'
import { fetchReleaseGroup, resolveSpotifyAlbumId, fetchRelease, fetchRecordingWithCredits } from '@/data/musicbrainz/client'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const DELAY_MS = 1150

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function main() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing required env vars')
    process.exit(1)
  }

  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)

  // ── Baseline: total canonical events (must not change) ───────────────────────
  const { count: baselineCount } = await db.from('listens').select('*', { count: 'exact', head: true })
  console.log(`\nBaseline: ${baselineCount} canonical events`)

  // ── Phase 1: Re-extract raw payload metadata ──────────────────────────────────
  console.log('\n── Phase 1: Re-extracting raw payload metadata from lb_raw_entries ──')
  const { data: rawEntries } = await db
    .from('lb_raw_entries')
    .select('listen_id, raw_payload')
    .not('listen_id', 'is', null)

  let p1Updated = 0
  for (const entry of rawEntries ?? []) {
    if (!entry.listen_id) continue
    const info = (entry.raw_payload as any)?.track_metadata?.additional_info ?? {}

    const spotifyAlbumIdRaw: string | undefined = info.spotify_album_id
    const spotifyAlbumId = spotifyAlbumIdRaw
      ? (spotifyAlbumIdRaw.match(/open\.spotify\.com\/album\/([A-Za-z0-9]+)/)?.[1] ?? spotifyAlbumIdRaw)
      : null

    const spotifyTrackIdRaw: string | undefined = info.spotify_id ?? info.origin_url
    let spotifyTrackId: string | null = null
    if (spotifyTrackIdRaw) {
      const parts = spotifyTrackIdRaw.split(':')
      if (parts.length === 3 && parts[1] === 'track') {
        spotifyTrackId = parts[2]
      } else {
        const m = spotifyTrackIdRaw.match(/open\.spotify\.com\/track\/([A-Za-z0-9]+)/)
        if (m) spotifyTrackId = m[1]
      }
    }

    const durationMs: number | null = info.duration_ms ?? null
    const lastfmReleaseMbid: string | null = info.lastfm_release_mbid ?? null
    const isrc: string | null = info.isrc ?? null
    const trackNumber: number | null = info.tracknumber ?? null
    const discNumber: number | null = info.discnumber ?? null

    const attributionConfidence: 'inferred' | 'unresolved' =
      (spotifyAlbumId || lastfmReleaseMbid) ? 'inferred' : 'unresolved'

    const updatePayload: Record<string, unknown> = {}
    if (spotifyTrackId) updatePayload.spotify_track_id = spotifyTrackId
    if (spotifyAlbumId) updatePayload.spotify_album_id = spotifyAlbumId
    if (durationMs != null) updatePayload.duration_ms = durationMs
    if (lastfmReleaseMbid) updatePayload.release_mbid = lastfmReleaseMbid

    const { error } = Object.keys(updatePayload).length
      ? await db.from('listens').update(updatePayload).eq('id', entry.listen_id)
      : { error: null }
    // Payload-level attribution only applies to listens no resolver has verified;
    // re-running the backfill must never downgrade a resolved ('exact') listen.
    await db.from('listens').update({ attribution_confidence: attributionConfidence })
      .eq('id', entry.listen_id).is('release_mbid_specific', null)
    if (error) console.error(`  listen ${entry.listen_id}: ${error.message}`)
    else p1Updated++
  }
  console.log(`  Updated ${p1Updated} listens`)

  // ── Phase 2: Enrich all albums (MB release-group data) ───────────────────────
  console.log('\n── Phase 2: Enriching albums with MB release-group data ──')
  const { data: albums } = await db
    .from('albums')
    .select('release_group_mbid, mb_title, display_name_override')
    .order('release_group_mbid')

  let p2Done = 0, p2Failed = 0
  for (const album of albums ?? []) {
    await delay(DELAY_MS)
    const rg = await fetchReleaseGroup(album.release_group_mbid).catch(() => null) // busy: counted as failed
    if (!rg) { p2Failed++; continue }

    const manualLocked = album.display_name_override != null
    const payload: Record<string, unknown> = {
      enriched_at: new Date().toISOString(),
    }

    if (!manualLocked) {
      payload.mb_title = rg.title
      payload.release_group_type = rg['primary-type'] ?? null
      payload.secondary_types = rg['secondary-types'] ?? []
      if (rg['first-release-date']) {
        const raw = rg['first-release-date']
        payload.first_release_date = raw.length === 4 ? `${raw}-01-01` : raw.length === 7 ? `${raw}-01` : raw.substring(0, 10)
      }
      if (rg['artist-credit']?.[0]?.artist?.id) {
        payload.artist_mbid = rg['artist-credit'][0].artist.id
      }

      // Derive spotify_release_name
      const { data: spotifyListen } = await db
        .from('listens')
        .select('album_name')
        .eq('release_group_mbid', album.release_group_mbid)
        .not('spotify_album_id', 'is', null)
        .limit(1)
        .maybeSingle()
      if (spotifyListen?.album_name) {
        payload.spotify_release_name = spotifyListen.album_name
      }
    }

    const { error } = await db.from('albums')
      .update(payload)
      .eq('release_group_mbid', album.release_group_mbid)
    if (error) { console.error(`  ${album.release_group_mbid}: ${error.message}`); p2Failed++ }
    else {
      console.log(`  ✓ ${rg.title}${manualLocked ? ' [override protected]' : ''}`)
      p2Done++

      // Upsert artist_credits for release_group
      for (let i = 0; i < (rg['artist-credit'] ?? []).length; i++) {
        const credit = rg['artist-credit'][i]
        await db.from('artists').upsert(
          { artist_mbid: credit.artist.id, artist_name: credit.artist.name },
          { onConflict: 'artist_mbid', ignoreDuplicates: true }
        )
        const { error: acErr } = await db.from('artist_credits').upsert({
          entity_type: 'release_group',
          entity_mbid: album.release_group_mbid,
          artist_mbid: credit.artist.id,
          credited_name: credit.name,
          join_phrase: credit.joinphrase ?? '',
          position: i + 1,
        }, { onConflict: 'entity_type,entity_mbid,artist_mbid,position' })
        if (acErr) console.warn(`  artist_credits upsert failed (rg ${album.release_group_mbid}): ${acErr.message}`)
      }
    }
  }
  console.log(`  Done: ${p2Done}, failed: ${p2Failed}`)

  // ── Phase 3: Resolve releases ────────────────────────────────────────────────
  console.log('\n── Phase 3: Resolving releases (Spotify album IDs → MB release MBIDs) ──')
  const { data: listensSpotify } = await db
    .from('listens')
    .select('id, spotify_album_id, release_group_mbid')
    .not('spotify_album_id', 'is', null)
    .is('release_mbid_specific', null)

  const seenAlbumIds = new Map<string, { releaseMbid: string | null; releaseGroupMbid: string | null; confidence: 'exact' | 'inferred' | 'unresolved' }>()
  const noResolutionIds = new Set<string>()
  let p3Done = 0

  for (const listen of listensSpotify ?? []) {
    if (!listen.spotify_album_id || !listen.release_group_mbid) continue
    if (!seenAlbumIds.has(listen.spotify_album_id)) {
      await delay(DELAY_MS)
      const res = await resolveSpotifyAlbumId(listen.spotify_album_id).catch(() => null)
      if (res) {
        seenAlbumIds.set(listen.spotify_album_id, res)
        if (res.releaseMbid) {
          await delay(DELAY_MS)
          const release = await fetchRelease(res.releaseMbid).catch(() => null)
          await db.from('releases').upsert({
            release_mbid: res.releaseMbid,
            // The release's own group, which need not be the one the play was filed under.
            release_group_mbid: res.releaseGroupMbid ?? release?.['release-group']?.id ?? listen.release_group_mbid,
            title: release?.title ?? 'Unknown Release',
            spotify_album_id: listen.spotify_album_id,
            release_date: release?.date ? release.date.substring(0, 10) : null,
            country: release?.country ?? null,
            total_tracks: release?.['track-count'] ?? null,
            attribution_confidence: res.confidence,
            enriched_at: new Date().toISOString(),
          }, { onConflict: 'release_mbid' })
        }
      } else {
        noResolutionIds.add(listen.spotify_album_id)
      }
    }

    const resolved = seenAlbumIds.get(listen.spotify_album_id)
    if (resolved) {
      const updatePayload: Record<string, unknown> = {
        attribution_confidence: resolved.confidence,
      }
      if (resolved.releaseMbid) {
        updatePayload.release_mbid_specific = resolved.releaseMbid
      }
      await db.from('listens').update(updatePayload).eq('id', listen.id)
      p3Done++
    } else if (noResolutionIds.has(listen.spotify_album_id)) {
      await db.from('listens').update({ attribution_confidence: 'unresolved' }).eq('id', listen.id)
    }
  }
  console.log(`  Resolved ${p3Done} listens`)

  // ── Phase 4: Enrich all recordings (artist credits, ISRC, track numbers) ─────
  console.log('\n── Phase 4: Enriching recordings with MB data ──')
  const { data: tracks } = await db
    .from('tracks')
    .select('recording_mbid')
    .order('recording_mbid')

  let p4Done = 0, p4Failed = 0
  for (const track of tracks ?? []) {
    await delay(DELAY_MS)
    const result = await fetchRecordingWithCredits(track.recording_mbid)
    if (!result) { p4Failed++; continue }

    const { recording, credits } = result
    const isrc = recording.isrcs?.[0] ?? null

    let trackNumber: number | null = null
    let discNumber: number | null = null
    for (let releaseIdx = 0; releaseIdx < (recording.releases ?? []).length; releaseIdx++) {
      const rel = recording.releases![releaseIdx]
      if (!rel.media) continue
      for (let d = 0; d < rel.media.length; d++) {
        const tracks = rel.media[d].tracks ?? []
        const matchingTrack = tracks.find(t =>
          (t as unknown as { recording?: { id: string } }).recording?.id === track.recording_mbid
        )
        if (matchingTrack) {
          trackNumber = matchingTrack.position
          discNumber = d + 1
          break
        }
      }
      if (trackNumber !== null) break
    }

    await db.from('tracks').update({ isrc, track_number: trackNumber, disc_number: discNumber })
      .eq('recording_mbid', track.recording_mbid)

    // Phase 4b: Update listens.duration_ms from tracks where listens didn't have it in payload
    if (recording.length) {
      const { error: durErr } = await db.from('listens')
        .update({ duration_ms: recording.length })
        .eq('recording_mbid', track.recording_mbid)
        .is('duration_ms', null)
      if (durErr) console.warn(`  duration_ms update failed for ${track.recording_mbid}: ${durErr.message}`)
    }

    for (let i = 0; i < credits.length; i++) {
      const credit = credits[i]
      await db.from('artists').upsert(
        { artist_mbid: credit.artist.id, artist_name: credit.artist.name },
        { onConflict: 'artist_mbid', ignoreDuplicates: true }
      )
      const { error: acErr } = await db.from('artist_credits').upsert({
        entity_type: 'recording',
        entity_mbid: track.recording_mbid,
        artist_mbid: credit.artist.id,
        credited_name: credit.name,
        join_phrase: credit.joinphrase ?? '',
        position: i + 1,
      }, { onConflict: 'entity_type,entity_mbid,artist_mbid,position' })
      if (acErr) console.warn(`  artist_credits upsert failed (rec ${track.recording_mbid}): ${acErr.message}`)
    }
    p4Done++
  }
  console.log(`  Done: ${p4Done}, failed: ${p4Failed}`)

  // ── Phase 5: Acceptance Report ───────────────────────────────────────────────
  console.log('\n── Acceptance Report ──')

  const { count: finalCount } = await db.from('listens').select('*', { count: 'exact', head: true })
  console.log(`Total canonical events: ${baselineCount} → ${finalCount} (must match)`)

  const { data: albumsAfter } = await db.from('albums').select('mb_title, spotify_release_name, display_name_override')
  const unknownCount = (albumsAfter ?? []).filter(a => a.mb_title === 'Unknown Album').length
  const withSpotify = (albumsAfter ?? []).filter(a => a.spotify_release_name).length
  const withOverride = (albumsAfter ?? []).filter(a => a.display_name_override).length
  console.log(`Albums total: ${(albumsAfter ?? []).length}`)
  console.log(`Albums still 'Unknown Album': ${unknownCount}`)
  console.log(`Albums with spotify_release_name: ${withSpotify}`)
  console.log(`Albums with manual override: ${withOverride}`)

  const { data: listensAfter } = await db.from('listens').select('attribution_confidence, duration_ms')
  const exact = (listensAfter ?? []).filter(l => l.attribution_confidence === 'exact').length
  const inferred = (listensAfter ?? []).filter(l => l.attribution_confidence === 'inferred').length
  const unresolved = (listensAfter ?? []).filter(l => l.attribution_confidence === 'unresolved').length
  const withDuration = (listensAfter ?? []).filter(l => l.duration_ms != null).length
  console.log(`\nAttribution: exact=${exact}, inferred=${inferred}, unresolved=${unresolved}`)
  console.log(`Listens with duration_ms: ${withDuration}`)

  const { count: creditsCount, error: creditsCountErr } = await db.from('artist_credits').select('*', { count: 'exact', head: true })
  if (creditsCountErr) console.warn(`  artist_credits count error: ${creditsCountErr.message}`)
  console.log(`artist_credits rows: ${creditsCount ?? 0}`)

  if (baselineCount !== finalCount) {
    console.error(`\nERROR: canonical event count changed! ${baselineCount} → ${finalCount}`)
    process.exit(1)
  }

  console.log('\n✓ Backfill complete')
}

main().catch(err => { console.error(err); process.exit(1) })
