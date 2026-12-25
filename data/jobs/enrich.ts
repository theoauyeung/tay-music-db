#!/usr/bin/env node
/**
 * Standalone metadata enrichment worker — runs directly in GitHub Actions.
 *
 * Reads from enrichment_jobs queue and processes batches:
 *   1. Claims a batch of jobs (SELECT FOR UPDATE SKIP LOCKED equivalent via status update)
 *   2. Fetches metadata from MusicBrainz at 1 req/sec
 *   3. Stores results in tracks/artists/albums tables
 *   4. Fetches artwork from Cover Art Archive, Deezer, and iTunes
 *   5. Marks jobs completed; failed jobs retry with backoff (max 5 attempts)
 *   6. Unclaimed jobs remain available if worker times out
 *
 * Usage: npx tsx data/jobs/enrich.ts [--batch-size=50] [--max-jobs=500] [--minutes=90]
 */

import { createHash } from 'crypto'
import { createWorkerClient } from '@/data/listenbrainz/ingest'
import { getDeezerArtistPhoto, isDeezerPlaceholder } from '@/data/artwork/deezer'
import { fetchAll } from '@/data/database/fetch-all'
import { getItunesAlbumArt } from '@/data/artwork/itunes'
import { normalizeImageUrl } from '@/data/artwork/hosts'
import { fileAlbums } from '@/data/musicbrainz/file-albums'
import { fetchReleaseGroup, fetchRecordingWithCredits } from '@/data/musicbrainz/client'

// ─── Config ───────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const BATCH_SIZE = parseInt(args['batch-size'] ?? '30')
const MAX_JOBS = parseInt(args['max-jobs'] ?? '500')

// No new batch starts after this: a busy MusicBrainz must not use up the whole run
const DEADLINE = Date.now() + parseFloat(args.minutes ?? '90') * 60_000

const MB_BASE = 'https://musicbrainz.org/ws/2'
const CAA_BASE = 'https://coverartarchive.org'
const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'
const MB_DELAY_MS = 1150
const MAX_RETRIES = 3

// ─── HTTP helpers ─────────────────────────────────────────────────────────────

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function fetchJson<T>(url: string, ua = UA): Promise<T | null> {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': ua, 'Accept': 'application/json' } })
      if (res.status === 404) return null
      if (res.status === 503 || res.status === 429) {
        await delay(MB_DELAY_MS * Math.pow(2, attempt + 1))
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`)
      return await res.json() as T
    } catch (err) {
      if (attempt >= MAX_RETRIES) return null
      await delay(MB_DELAY_MS * Math.pow(2, attempt))
    }
  }
  return null
}

// ─── MusicBrainz ─────────────────────────────────────────────────────────────

async function fetchArtistMB(mbid: string) {
  await delay(MB_DELAY_MS)
  return fetchJson<{
    id: string; name: string; country?: string; type?: string
    'life-span'?: { begin?: string }
    tags?: Array<{ name: string; count: number }>
    relations?: Array<{ type: string; url?: { resource: string } }>
  }>(`${MB_BASE}/artist/${mbid}?inc=tags+url-rels&fmt=json`)
}

// ─── Cover Art Archive ────────────────────────────────────────────────────────

async function fetchCAA(releaseGroupMbid: string): Promise<string | null> {
  try {
    const res = await fetch(`${CAA_BASE}/release-group/${releaseGroupMbid}`, {
      headers: { 'User-Agent': UA }, redirect: 'follow',
    })
    if (!res.ok) return null
    const data = await res.json() as { images?: Array<{ front?: boolean; image: string; thumbnails?: { 500?: string; small?: string } }> }
    const front = data.images?.find(i => i.front) ?? data.images?.[0]
    return normalizeImageUrl(front?.thumbnails?.['500'] ?? front?.thumbnails?.small ?? front?.image)
  } catch { return null }
}

// ─── Wikidata artist photo ────────────────────────────────────────────────────

async function fetchWikidataPhoto(wikidataId: string): Promise<{ url: string; attribution: string } | null> {
  try {
    const res = await fetch(
      `https://www.wikidata.org/wiki/Special:EntityData/${wikidataId}.json`,
      { headers: { 'User-Agent': UA } }
    )
    if (!res.ok) return null
    const data = await res.json() as { entities: Record<string, { claims?: { P18?: Array<{ mainsnak: { datavalue?: { value: string | { value: string } } } }> } }> }
    const entity = data.entities[wikidataId]
    const raw = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value
    if (!raw) return null
    const fileNameRaw = typeof raw === 'string' ? raw : raw.value
    if (!fileNameRaw) return null
    const fileName = fileNameRaw.replace(/ /g, '_')
    const md5 = createHash('md5').update(fileName).digest('hex')
    return {
      url: `https://upload.wikimedia.org/wikipedia/commons/${md5[0]}/${md5.substring(0, 2)}/${encodeURIComponent(fileName)}`,
      attribution: `Wikimedia Commons / ${wikidataId}`,
    }
  } catch { return null }
}

// ─── Job processor ────────────────────────────────────────────────────────────

type DB = ReturnType<typeof createWorkerClient>

async function processRecording(db: DB, entityId: string): Promise<void> {
  const result = await fetchRecordingWithCredits(entityId)
  if (!result) throw new Error('Recording not found in MusicBrainz')

  const { recording, credits } = result
  const release = recording.releases?.[0]
  const releaseGroup = release?.['release-group']

  // Find track position for this specific recording
  let trackNumber: number | null = null
  let discNumber: number | null = null
  for (let releaseIdx = 0; releaseIdx < (recording.releases ?? []).length; releaseIdx++) {
    const rel = recording.releases![releaseIdx]
    if (!rel.media) continue
    for (let d = 0; d < rel.media.length; d++) {
      const tracks = rel.media[d].tracks ?? []
      const matchingTrack = tracks.find(t =>
        (t as unknown as { recording?: { id: string } }).recording?.id === entityId
      )
      if (matchingTrack) {
        trackNumber = matchingTrack.position
        discNumber = d + 1
        break
      }
    }
    if (trackNumber !== null) break
  }

  const isrc = recording.isrcs?.[0] ?? null

  await db.from('tracks').upsert({
    recording_mbid: entityId,
    track_name: recording.title,
    duration_ms: recording.length ?? null,
    artist_mbid: credits[0]?.artist?.id ?? null,
    release_mbid: release?.id ?? null,
    release_group_mbid: releaseGroup?.id ?? null,
    spotify_track_id: null,
    artwork_url: null,
    artwork_source: null,
    isrc,
    track_number: trackNumber,
    disc_number: discNumber,
    mbid_resolved_at: new Date().toISOString(),
    enriched_at: new Date().toISOString(),
  }, { onConflict: 'recording_mbid' })

  // ── Artist credits for recording ────────────────────────────────────────────
  for (let i = 0; i < credits.length; i++) {
    const credit = credits[i]
    await db.from('artists').upsert(
      { artist_mbid: credit.artist.id, artist_name: credit.artist.name },
      { onConflict: 'artist_mbid', ignoreDuplicates: true }
    )
    await db.from('artist_credits').upsert({
      entity_type: 'recording',
      entity_mbid: entityId,
      artist_mbid: credit.artist.id,
      credited_name: credit.name,
      join_phrase: credit.joinphrase ?? '',
      position: i + 1,
    }, { onConflict: 'entity_type,entity_mbid,artist_mbid,position' })
  }

  // ── Enqueue dependent jobs ──────────────────────────────────────────────────
  if (credits[0]?.artist?.id) {
    await db.from('enrichment_jobs').upsert({
      entity_type: 'artist', entity_id: credits[0].artist.id,
      priority: 20, status: 'pending', next_retry_at: new Date().toISOString(),
    }, { onConflict: 'entity_type,entity_id', ignoreDuplicates: true })
  }
  if (releaseGroup?.id) {
    await db.from('enrichment_jobs').upsert({
      entity_type: 'album', entity_id: releaseGroup.id,
      priority: 40, status: 'pending', next_retry_at: new Date().toISOString(),
    }, { onConflict: 'entity_type,entity_id', ignoreDuplicates: true })
  }
}

async function processArtist(db: DB, entityId: string, artistName?: string): Promise<void> {
  const artist = await fetchArtistMB(entityId)
  if (!artist) throw new Error('Artist not found in MusicBrainz')

  const wikidataRel = artist.relations?.find(r => r.type === 'wikidata' && r.url?.resource.includes('wikidata.org'))
  const wikidataId = wikidataRel?.url?.resource.split('/').pop() ?? null
  const topTags = (artist.tags ?? []).sort((a, b) => b.count - a.count).slice(0, 5).map(t => t.name)

  // Guard: skip photo fields if manually locked
  const { data: existingArtist } = await db
    .from('artists')
    .select('photo_source')
    .eq('artist_mbid', entityId)
    .single()
  const manualPhotoLocked = existingArtist?.photo_source === 'manual'

  let photoUrl: string | null = null
  let photoSource: string | null = null
  let photoAttribution: string | null = null
  let photoConfidence: 'verified' | 'name-match' | 'placeholder' | null = null

  if (!manualPhotoLocked) {
    const nameForLookup = artistName ?? artist.name

    // 1. Deezer (MB URL relation = verified; name search = name-match)
    const deezer = await getDeezerArtistPhoto(nameForLookup, artist.relations ?? [])
    if (deezer) {
      photoUrl = deezer.photoUrl
      photoSource = 'deezer'
      photoAttribution = `${deezer.attribution} — ${deezer.deezerArtistUrl}`
      photoConfidence = deezer.confidence

      // Record in artwork_sources
      await db.from('artwork_sources').upsert({
        entity_type: 'artist',
        entity_id: entityId,
        provider: 'deezer',
        provider_entity_id: deezer.deezerId,
        image_url: deezer.photoUrl,
        image_type: 'profile',
        attribution: photoAttribution,
        license: 'Non-commercial use with attribution',
        cache_policy: deezer.confidence === 'verified' ? 'permanent' : 'refresh_30d',
        verified_at: new Date().toISOString(),
      }, { onConflict: 'entity_type,entity_id,provider' })
    }

    // 2. Wikidata fallback
    if (!photoUrl && wikidataId) {
      const wikiPhoto = await fetchWikidataPhoto(wikidataId)
      if (wikiPhoto) {
        photoUrl = wikiPhoto.url
        photoSource = 'wikidata'
        photoAttribution = wikiPhoto.attribution
        photoConfidence = 'verified'

        await db.from('artwork_sources').upsert({
          entity_type: 'artist',
          entity_id: entityId,
          provider: 'wikidata',
          image_url: wikiPhoto.url,
          image_type: 'profile',
          attribution: wikiPhoto.attribution,
          license: 'Various (see Wikimedia)',
          cache_policy: 'permanent',
          verified_at: new Date().toISOString(),
        }, { onConflict: 'entity_type,entity_id,provider' })
      }
    }

    // 3. No photo found — mark as placeholder for future retry
    if (!photoUrl) {
      photoConfidence = 'placeholder'
    }
  }

  await db.from('artists').upsert({
    artist_mbid: artist.id,
    artist_name: artist.name,
    country: artist.country ?? null,
    begin_year: artist['life-span']?.begin ? parseInt(artist['life-span'].begin.substring(0, 4)) : null,
    artist_type: artist.type ?? null,
    genres: topTags,
    ...(manualPhotoLocked ? {} : {
      photo_url: normalizeImageUrl(photoUrl),
      photo_source: photoSource,
      photo_attribution: photoAttribution,
      photo_confidence: photoConfidence,
    }),
    enriched_at: new Date().toISOString(),
  }, { onConflict: 'artist_mbid' })
}

/** The most frequent value (the first seen on a tie); null for none. */
export function mostCommon(values: string[]): string | null {
  const n = new Map<string, number>()
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1)
  let best: string | null = null
  for (const [v, c] of n) if (best === null || c > n.get(best)!) best = v
  return best
}

async function processAlbum(db: DB, entityId: string): Promise<void> {
  const { data: existing } = await db
    .from('albums')
    .select('release_group_mbid, artwork_source, mb_title, artist_mbid, release_date, display_name_override')
    .eq('release_group_mbid', entityId)
    .single()
  const manualArtLocked = existing?.artwork_source === 'manual'
  const manualNameLocked = existing?.display_name_override != null

  // ── Fetch MB release-group metadata ────────────────────────────────────────
  const rg = await fetchReleaseGroup(entityId)

  // ── Artwork ────────────────────────────────────────────────────────────────
  let artworkUrl: string | null = await fetchCAA(entityId)
  let artworkSource: string | null = artworkUrl ? 'cover_art_archive' : null

  if (!artworkUrl && !manualArtLocked) {
    const titleForItunes = rg?.title ?? (existing?.mb_title !== 'Unknown Album' ? existing?.mb_title : null)
    if (titleForItunes) {
      let artistName: string | undefined
      const artistMbidForLookup = rg?.['artist-credit']?.[0]?.artist?.id ?? existing?.artist_mbid
      if (artistMbidForLookup) {
        const { data: artistRow } = await db
          .from('artists')
          .select('artist_name')
          .eq('artist_mbid', artistMbidForLookup)
          .single()
        artistName = artistRow?.artist_name
      }
      if (artistName) {
        const itunes = await getItunesAlbumArt(artistName, titleForItunes)
        if (itunes) {
          artworkUrl = itunes.artworkUrl
          artworkSource = 'itunes'
          await db.from('artwork_sources').upsert({
            entity_type: 'album',
            entity_id: entityId,
            provider: 'itunes',
            provider_entity_id: String(itunes.collectionId),
            image_url: itunes.artworkUrl,
            image_type: 'front',
            attribution: itunes.attribution,
            license: 'Apple iTunes — personal use with attribution',
            cache_policy: 'refresh_30d',
            verified_at: new Date().toISOString(),
          }, { onConflict: 'entity_type,entity_id,provider' })
        }
      }
    }
  }

  // ── Build album upsert payload ─────────────────────────────────────────────
  const albumPayload: Record<string, unknown> = {
    release_group_mbid: entityId,
    enriched_at: new Date().toISOString(),
  }

  if (rg && !manualNameLocked) {
    albumPayload.mb_title = rg.title
    albumPayload.release_group_type = rg['primary-type'] ?? null
    albumPayload.secondary_types = rg['secondary-types'] ?? []
    if (rg['first-release-date']) {
      const raw = rg['first-release-date']
      albumPayload.first_release_date = raw.length === 4 ? `${raw}-01-01` : raw.length === 7 ? `${raw}-01` : raw.substring(0, 10)
    }
  } else if (!existing) {
    albumPayload.mb_title = 'Unknown Album'
  }

  // Always derive artist_mbid from MB credits when MB data is available
  if (rg?.['artist-credit']?.[0]?.artist?.id) {
    albumPayload.artist_mbid = rg['artist-credit'][0].artist.id
  }

  // Always derive spotify_release_name, even when name is manually overridden:
  // the spelling most of its Spotify plays carry ("TIMELESS", not "Timeless").
  if (rg) {
    const { data: spotifyPlays } = await db
      .from('listens')
      .select('album_name')
      .eq('release_group_mbid', entityId)
      .not('spotify_album_id', 'is', null)
      .not('album_name', 'is', null)
      .limit(1000)
    const name = mostCommon((spotifyPlays ?? []).map((l: { album_name: string }) => l.album_name))
    albumPayload.spotify_release_name = name
  }

  if (artworkUrl && !manualArtLocked) {
    albumPayload.artwork_url = normalizeImageUrl(artworkUrl)
    albumPayload.artwork_source = artworkSource
  }

  if (!existing) {
    albumPayload.release_mbid = null
    albumPayload.artist_mbid = albumPayload.artist_mbid ?? null
  }

  await db.from('albums').upsert(albumPayload, { onConflict: 'release_group_mbid' })

  // ── Artist credits for release_group ───────────────────────────────────────
  if (rg?.['artist-credit'] && rg['artist-credit'].length > 0) {
    for (let i = 0; i < rg['artist-credit'].length; i++) {
      const credit = rg['artist-credit'][i]
      await db.from('artists').upsert(
        { artist_mbid: credit.artist.id, artist_name: credit.artist.name },
        { onConflict: 'artist_mbid', ignoreDuplicates: true }
      )
      await db.from('artist_credits').upsert({
        entity_type: 'release_group',
        entity_mbid: entityId,
        artist_mbid: credit.artist.id,
        credited_name: credit.name,
        join_phrase: credit.joinphrase ?? '',
        position: i + 1,
      }, { onConflict: 'entity_type,entity_mbid,artist_mbid,position' })
    }
  }

  // ── CAA artwork_sources record ─────────────────────────────────────────────
  if (artworkUrl && !manualArtLocked && artworkSource === 'cover_art_archive') {
    await db.from('artwork_sources').upsert({
      entity_type: 'album',
      entity_id: entityId,
      provider: 'cover_art_archive',
      image_url: artworkUrl,
      image_type: 'front',
      license: 'Various (see Cover Art Archive)',
      cache_policy: 'permanent',
      verified_at: new Date().toISOString(),
    }, { onConflict: 'entity_type,entity_id,provider' })
  }
}

// ─── Broken-URL detection ─────────────────────────────────────────────────────

/**
 * Check whether a URL is permanently broken, temporarily unavailable, or fine.
 * HEAD first; falls back to GET with Range if HEAD returns 405.
 * Returns 'broken' only on permanent failures (404/410).
 * Returns 'temporary' on 5xx or network timeout.
 * Returns 'ok' on 200/206.
 */
export async function checkImageUrl(url: string): Promise<'ok' | 'broken' | 'temporary'> {
  try {
    let res = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    })
    if (res.status === 405) {
      res = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': UA, Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(8000),
      })
    }
    if (res.status === 404 || res.status === 410) return 'broken'
    if (isDeezerPlaceholder(res.url ?? '')) return 'broken' // sent on to the grey silhouette
    if (res.status >= 500) return 'temporary'
    return 'ok'
  } catch {
    return 'temporary'  // Network error or timeout — don't mark broken
  }
}

/** Returns true for permanently unavailable URLs (404/410, not 5xx/timeout). */
async function isUrlBroken(url: string): Promise<boolean> {
  const result = await checkImageUrl(url)
  return result === 'broken'
}

/**
 * Deezer now and then shows its grey silhouette for an artist who has a photo.
 * Every Deezer photo is checked on every run: one that fails three times is hidden
 * (the site shows the artist's initial), and it returns as soon as it loads again.
 */
async function checkDeezerPhotos(db: DB): Promise<void> {
  const photos = await fetchAll<{ artist_mbid: string; photo_url: string; image_broken: boolean }>(() => db.from('artists')
    .select('artist_mbid, photo_url, image_broken').eq('photo_source', 'deezer').not('photo_url', 'is', null).order('artist_mbid'))
  let hidden = 0, back = 0, next = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < photos.length) {
      const p = photos[next++]
      let state = await checkImageUrl(p.photo_url)
      for (let i = 0; i < 2 && state === 'broken'; i++) {
        await new Promise(r => setTimeout(r, 2000))
        state = await checkImageUrl(p.photo_url)
      }
      if (state === 'temporary' || (state === 'broken') === p.image_broken) continue
      const { error } = await db.from('artists').update({ image_broken: state === 'broken', image_last_checked_at: new Date().toISOString() }).eq('artist_mbid', p.artist_mbid)
      if (error) throw new Error(`Saving a photo check failed: ${error.message}`)
      if (state === 'broken') hidden++; else back++
    }
  }))
  console.log(`Deezer photos: ${photos.length} checked, ${hidden} newly hidden, ${back} back`)
}

/**
 * Staggered broken-URL health check.
 * Checks the oldest-checked 20% of artists and albums per run.
 * Marks image_broken=true on permanent failures, re-enqueues enrichment.
 * Skips manual overrides.
 */
async function checkBrokenImages(db: DB, artistBatch = 6, albumBatch = 8): Promise<void> {
  console.log('\n── Broken-image check ──────────────────────────────────────────')

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  // Artists
  const { data: artists } = await db
    .from('artists')
    .select('artist_mbid, photo_url, photo_source')
    .not('photo_url', 'is', null)
    .neq('photo_source', 'manual')
    .or(`image_last_checked_at.is.null,image_last_checked_at.lt.${sevenDaysAgo}`)
    .order('image_last_checked_at', { ascending: true, nullsFirst: true })
    .limit(artistBatch)

  for (const artist of artists ?? []) {
    if (!artist.photo_url) continue
    const broken = await isUrlBroken(artist.photo_url)
    await db.from('artists').update({
      image_broken: broken,
      image_last_checked_at: new Date().toISOString(),
    }).eq('artist_mbid', artist.artist_mbid)

    if (broken) {
      console.log(`  ✗ Broken artist photo: ${artist.artist_mbid}`)
      await db.from('enrichment_jobs').upsert({
        entity_type: 'artist',
        entity_id: artist.artist_mbid,
        priority: 15,
        status: 'pending',
        next_retry_at: new Date().toISOString(),
      }, { onConflict: 'entity_type,entity_id' })
    }
  }

  // Albums
  const { data: albums } = await db
    .from('albums')
    .select('release_group_mbid, artwork_url, artwork_source')
    .not('artwork_url', 'is', null)
    .neq('artwork_source', 'manual')
    .or(`image_last_checked_at.is.null,image_last_checked_at.lt.${sevenDaysAgo}`)
    .order('image_last_checked_at', { ascending: true, nullsFirst: true })
    .limit(albumBatch)

  for (const album of albums ?? []) {
    if (!album.artwork_url) continue
    const broken = await isUrlBroken(album.artwork_url)
    await db.from('albums').update({
      image_broken: broken,
      image_last_checked_at: new Date().toISOString(),
    }).eq('release_group_mbid', album.release_group_mbid)

    if (broken) {
      console.log(`  ✗ Broken album art: ${album.release_group_mbid}`)
      await db.from('enrichment_jobs').upsert({
        entity_type: 'album',
        entity_id: album.release_group_mbid,
        priority: 25,
        status: 'pending',
        next_retry_at: new Date().toISOString(),
      }, { onConflict: 'entity_type,entity_id' })
    }
  }

  console.log(`  Checked ${(artists ?? []).length} artists, ${(albums ?? []).length} albums`)
}

async function printCoverageReport(db: DB): Promise<void> {
  console.log('\n╔══════════════════════════════════════════════════════════╗')
  console.log('║                  Artwork Coverage Report                 ║')
  console.log('╚══════════════════════════════════════════════════════════╝')

  const [
    { count: totalArtists },
    { count: artistsWithPhoto },
    { count: brokenArtists },
    { data: artistsBySrc },
  ] = await Promise.all([
    db.from('artists').select('*', { count: 'exact', head: true }),
    db.from('artists').select('*', { count: 'exact', head: true }).not('photo_url', 'is', null),
    db.from('artists').select('*', { count: 'exact', head: true }).eq('image_broken', true),
    db.from('artists').select('photo_source').not('photo_url', 'is', null),
  ])

  const [
    { count: totalAlbums },
    { count: albumsWithArt },
    { count: brokenAlbums },
    { data: albumsBySrc },
  ] = await Promise.all([
    db.from('albums').select('*', { count: 'exact', head: true }),
    db.from('albums').select('*', { count: 'exact', head: true }).not('artwork_url', 'is', null),
    db.from('albums').select('*', { count: 'exact', head: true }).eq('image_broken', true),
    db.from('albums').select('artwork_source').not('artwork_url', 'is', null),
  ])

  const { count: totalTracks } = await db.from('tracks').select('*', { count: 'exact', head: true })

  // Source breakdown
  const artistSrcCount: Record<string, number> = {}
  for (const r of artistsBySrc ?? []) {
    const src = r.photo_source ?? 'unknown'
    artistSrcCount[src] = (artistSrcCount[src] ?? 0) + 1
  }
  const albumSrcCount: Record<string, number> = {}
  for (const r of albumsBySrc ?? []) {
    const src = r.artwork_source ?? 'unknown'
    albumSrcCount[src] = (albumSrcCount[src] ?? 0) + 1
  }

  const ap = totalArtists ? Math.round((artistsWithPhoto ?? 0) / totalArtists * 100) : 0
  const alp = totalAlbums ? Math.round((albumsWithArt ?? 0) / totalAlbums * 100) : 0

  console.log(`\n  Artists:     ${artistsWithPhoto}/${totalArtists} with photo (${ap}%)`)
  for (const [src, n] of Object.entries(artistSrcCount).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${src.padEnd(20)} ${n}`)
  }
  console.log(`  Broken artist photos: ${brokenArtists}`)

  console.log(`\n  Albums:      ${albumsWithArt}/${totalAlbums} with art (${alp}%)`)
  for (const [src, n] of Object.entries(albumSrcCount).sort((a, b) => b[1] - a[1])) {
    console.log(`    ${src.padEnd(20)} ${n}`)
  }
  console.log(`  Broken album art: ${brokenAlbums}`)

  console.log(`\n  Tracks:      ${totalTracks} total`)

  const { count: pendingJobs } = await db
    .from('enrichment_jobs')
    .select('*', { count: 'exact', head: true })
    .in('status', ['pending', 'processing'])
  console.log(`  Pending enrichment jobs: ${pendingJobs}`)
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Tay Music DB — Enrichment Worker ===')
  console.log(`Started at: ${new Date().toISOString()}`)
  console.log(`Batch size: ${BATCH_SIZE}, Max jobs: ${MAX_JOBS}`)

  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('Missing required environment variables')
    process.exit(1)
  }

  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)

  await fileAlbums(db)

  let processed = 0, succeeded = 0, failed = 0

  while (processed < MAX_JOBS && Date.now() < DEADLINE) {
    // Claim a batch of pending jobs
    const { data: jobs } = await db
      .from('enrichment_jobs')
      .select('id, entity_type, entity_id, attempt_count, max_attempts')
      .in('status', ['pending'])
      .lte('next_retry_at', new Date().toISOString())
      .order('priority', { ascending: true })
      .limit(BATCH_SIZE)

    if (!jobs || jobs.length === 0) {
      console.log('\nNo pending jobs — enrichment complete')
      break
    }

    // Mark batch as processing (safe claim)
    const jobIds = jobs.map(j => j.id)
    await db.from('enrichment_jobs')
      .update({ status: 'processing', last_attempted_at: new Date().toISOString() })
      .in('id', jobIds)

    for (const job of jobs) {
      process.stdout.write(`  [${job.entity_type}] ${job.entity_id.substring(0, 8)}... `)

      try {
        if (job.entity_type === 'recording') {
          await processRecording(db, job.entity_id)
        } else if (job.entity_type === 'artist') {
          await processArtist(db, job.entity_id)
        } else if (job.entity_type === 'album') {
          await processAlbum(db, job.entity_id)
        }

        await db.from('enrichment_jobs').update({
          status: 'completed',
          completed_at: new Date().toISOString(),
          attempt_count: job.attempt_count + 1,
        }).eq('id', job.id)

        console.log('✓')
        succeeded++
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err)
        const nextAttempt = job.attempt_count + 1
        const isFinal = nextAttempt >= job.max_attempts

        await db.from('enrichment_jobs').update({
          status: isFinal ? 'failed' : 'pending',
          attempt_count: nextAttempt,
          last_error: errMsg,
          next_retry_at: isFinal ? null : new Date(Date.now() + Math.pow(2, nextAttempt) * 60_000).toISOString(),
        }).eq('id', job.id)

        console.log(`✗ (attempt ${nextAttempt}/${job.max_attempts}): ${errMsg}`)
        failed++
      }

      processed++
    }

    console.log(`Progress: ${processed} processed, ${succeeded} succeeded, ${failed} failed`)
  }

  console.log(`\nEnrichment complete: ${succeeded} succeeded, ${failed} failed`)

  await checkBrokenImages(db)
  await checkDeezerPhotos(db)
  await printCoverageReport(db)
}

// Only run main when executed directly (not when imported by tests)
const isMain = process.argv[1]?.endsWith('enrich.ts') || process.argv[1]?.endsWith('enrich.js')
if (isMain) {
  main().catch(err => {
    console.error('Unhandled error:', err)
    process.exit(1)
  })
}
