/**
 * The daily album pass (enrich job): looks up each Spotify album in
 * MusicBrainz once, links plays ListenBrainz could not map through their
 * Last.fm release, then files every play under the album the rules choose
 * (album-choice.ts), so corrections and overrides reach plays already stored.
 */
import { fetchAll, fetchIn } from '@/data/database/fetch-all'
import { AlbumRules, type AlbumOverride, type SpotifyAlbumLink } from './album-choice'
import { fetchRelease, resolveSpotifyAlbumId, MusicBrainzUnavailable } from './client'
import { planAlbumLookups, buildListenUpdates, type AlbumResolution } from './link-albums'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

const LINK_COLUMNS = 'spotify_album_id, release_group_mbid, release_mbid'
const RECHECK_DAYS = 30 // an album MusicBrainz did not link is asked again after this long
const LOOKUP_CAP = Number(process.env.ALBUM_LINK_CAP ?? 40)

/** Rows of a table added by migration 015; none, with a warning, until it is applied. */
async function optional<T>(table: string, read: () => Promise<T[]>): Promise<T[]> {
  try { return await read() } catch (e) {
    console.warn(`  [albums] ${table} unavailable (${(e as Error).message}); apply migration 015`)
    return []
  }
}

/** The album rules, with the links for these Spotify albums (all links when omitted). */
export async function loadAlbumRules(db: DB, spotifyAlbumIds?: string[]): Promise<AlbumRules> {
  const [overrides, links] = await Promise.all([
    optional('album_overrides', () => fetchAll<AlbumOverride>(() => db.from('album_overrides')
      .select('spotify_album_id, artist_name, album_name, release_group_mbid').order('id'))),
    optional('spotify_album_links', () => spotifyAlbumIds
      ? fetchIn<SpotifyAlbumLink>(spotifyAlbumIds, chunk => db.from('spotify_album_links').select(LINK_COLUMNS)
          .in('spotify_album_id', chunk).order('spotify_album_id'))
      : fetchAll<SpotifyAlbumLink>(() => db.from('spotify_album_links').select(LINK_COLUMNS).order('spotify_album_id'))),
  ])
  return new AlbumRules(overrides, links)
}

export interface StoredPlay {
  id: string
  artist_name: string
  album_name: string | null
  spotify_album_id: string | null
  release_mbid: string | null
  release_group_mbid: string | null
  release_mbid_specific: string | null
  /** ListenBrainz's own mapping, from the stored payload. */
  lb_release_group: string | null
}

/** Look up Spotify albums not yet asked (or not linked for a month). Returns how many were asked. */
async function lookUpSpotifyAlbums(db: DB, plays: StoredPlay[]): Promise<number> {
  const known = await optional('spotify_album_links', () => fetchAll<{ spotify_album_id: string; release_group_mbid: string | null; checked_at: string }>(
    () => db.from('spotify_album_links').select('spotify_album_id, release_group_mbid, checked_at').order('spotify_album_id')))
  const fresh = new Set(known
    .filter(k => k.release_group_mbid || Date.now() - Date.parse(k.checked_at) < RECHECK_DAYS * 86_400_000)
    .map(k => k.spotify_album_id))
  const todo = [...new Set(plays.map(p => p.spotify_album_id).filter((id): id is string => !!id && !fresh.has(id)))].slice(0, LOOKUP_CAP)

  let asked = 0
  for (const id of todo) {
    let link: SpotifyAlbumLink
    try {
      const r = await resolveSpotifyAlbumId(id)
      // The URL lookup names the release but not always its group: ask the release itself.
      const group = r?.releaseGroupMbid ?? (r?.releaseMbid ? (await fetchRelease(r.releaseMbid))?.['release-group']?.id ?? null : null)
      link = { spotify_album_id: id, release_group_mbid: group, release_mbid: r?.releaseMbid ?? null }
    } catch (e) {
      if (e instanceof MusicBrainzUnavailable) { console.warn('  [albums] MusicBrainz is not answering; the rest wait for the next run'); break }
      console.warn(`  [albums] ${id}: ${(e as Error).message}`)
      continue
    }
    const { error } = await db.from('spotify_album_links').upsert({ ...link, checked_at: new Date().toISOString() }, { onConflict: 'spotify_album_id' })
    if (error) { console.warn(`  [albums] could not save the link for ${id}: ${error.message}`); break }
    asked++
  }
  return asked
}

/** Plays ListenBrainz never mapped and with no Spotify album: try their Last.fm release. */
async function linkLastfmReleases(db: DB, plays: StoredPlay[]): Promise<number> {
  const unlinked = plays.filter(p => !p.release_group_mbid && !p.spotify_album_id && p.release_mbid)
  const resolutions = new Map<string, AlbumResolution | null>()
  for (const lk of planAlbumLookups(unlinked, LOOKUP_CAP)) {
    try {
      const rg = (await fetchRelease(lk.id))?.['release-group']?.id ?? null
      resolutions.set(`release:${lk.id}`, rg ? { releaseGroupMbid: rg, releaseMbid: lk.id, confidence: 'inferred' } : null)
    } catch (e) {
      if (e instanceof MusicBrainzUnavailable) break
    }
  }
  const updates = buildListenUpdates(unlinked, resolutions)
  for (const [id, u] of updates) {
    await db.from('listens').update(u).eq('id', id)
    const p = plays.find(x => x.id === id)!
    p.release_group_mbid = p.lb_release_group = u.release_group_mbid
  }
  return updates.size
}

/** Re-enrich these albums: new ones get their metadata, changed ones their Spotify name. */
export async function queueAlbums(db: DB, groups: Iterable<string>): Promise<void> {
  const rows = [...new Set(groups)].map(rg => ({
    entity_type: 'album', entity_id: rg, status: 'pending', priority: 20, attempt_count: 0, next_retry_at: new Date().toISOString(),
  }))
  for (let i = 0; i < rows.length; i += 500) {
    await db.from('enrichment_jobs').upsert(rows.slice(i, i + 500), { onConflict: 'entity_type,entity_id' })
  }
}

/** File the stored plays under the album the rules choose. Returns the plays moved. */
export async function applyAlbumRules(db: DB, plays: StoredPlay[], rules: AlbumRules): Promise<number> {
  const moves = new Map<string, { update: Record<string, unknown>; ids: string[]; from: Set<string> }>()
  for (const p of plays) {
    const choice = rules.choose({ ...p, release_group_mbid: p.lb_release_group ?? p.release_group_mbid })
    // A release only belongs with the group it came from.
    const specific = choice.chosen_by === 'listenbrainz' ? p.release_mbid_specific : choice.release_mbid_specific
    if (choice.release_group_mbid === p.release_group_mbid && specific === p.release_mbid_specific) continue
    const update: Record<string, unknown> = { release_group_mbid: choice.release_group_mbid, release_mbid_specific: specific }
    if (choice.chosen_by === 'spotify' && specific) update.attribution_confidence = 'exact'
    const key = JSON.stringify(update)
    const m = moves.get(key) ?? { update, ids: [], from: new Set<string>() }
    m.ids.push(p.id)
    if (p.release_group_mbid) m.from.add(p.release_group_mbid)
    moves.set(key, m)
  }
  const touched = new Set<string>()
  let moved = 0
  for (const { update, ids, from } of moves.values()) {
    for (let i = 0; i < ids.length; i += 150) {
      const { error } = await db.from('listens').update(update).in('id', ids.slice(i, i + 150))
      if (error) { console.warn(`  [albums] could not move plays: ${error.message}`); continue }
      moved += Math.min(150, ids.length - i)
    }
    if (update.release_group_mbid) touched.add(update.release_group_mbid as string)
    for (const rg of from) touched.add(rg)
  }
  await queueAlbums(db, touched)
  return moved
}

/** Albums left as "Unknown Album" because MusicBrainz was busy: enrich them again, at most daily. */
async function retryUnknownAlbums(db: DB): Promise<number> {
  const { data } = await db.from('albums').select('release_group_mbid')
    .eq('mb_title', 'Unknown Album').is('display_name_override', null)
    .lt('enriched_at', new Date(Date.now() - 86_400_000).toISOString())
  await queueAlbums(db, (data ?? []).map((a: { release_group_mbid: string }) => a.release_group_mbid))
  return data?.length ?? 0
}

/** Every stored play with an album to go by (Spotify history rows have none). */
export async function loadAlbumPlays(db: DB): Promise<StoredPlay[]> {
  return fetchAll<StoredPlay>(() => db.from('listens')
    .select('id, artist_name, album_name, spotify_album_id, release_mbid, release_group_mbid, release_mbid_specific, lb_release_group:raw_data->track_metadata->mbid_mapping->>release_group_mbid')
    .neq('source', 'spotify_history')
    .order('listened_at', { ascending: false }).order('id'))
}

/** Refile the stored plays under the current rules, without asking MusicBrainz (after an override changes). */
export async function refileStoredPlays(db: DB): Promise<number> {
  return applyAlbumRules(db, await loadAlbumPlays(db), await loadAlbumRules(db))
}

export async function fileAlbums(db: DB): Promise<void> {
  console.log('\n── Albums ──────────────────────────────────────────────────────')
  const plays = await loadAlbumPlays(db)
  const asked = await lookUpSpotifyAlbums(db, plays)
  const linked = await linkLastfmReleases(db, plays)
  const moved = await applyAlbumRules(db, plays, await loadAlbumRules(db))
  const retried = await retryUnknownAlbums(db)
  console.log(`  ${asked} Spotify albums looked up, ${linked} plays linked by Last.fm release, ${moved} plays refiled, ${retried} unknown albums retried`)
}
