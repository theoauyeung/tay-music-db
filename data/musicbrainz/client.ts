import type { SearchRecording } from './history-match'

const MB_BASE = 'https://musicbrainz.org/ws/2'
const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'
const MB_DELAY_MS = 1150

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

/** MusicBrainz did not answer (busy, rate limited or unreachable): try again later, unlike a 404. */
export class MusicBrainzUnavailable extends Error {}

/** The document, null on 404; throws MusicBrainzUnavailable when MusicBrainz never answered. */
async function mbFetchStrict<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
        signal: AbortSignal.timeout(30_000), // a busy MusicBrainz may never answer
      })
      if (res.status === 404) return null
      if (res.status === 503 || res.status === 429) {
        await delay(MB_DELAY_MS * Math.pow(2, attempt + 1))
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`)
      return await res.json() as T
    } catch {
      if (attempt >= 3) break
      await delay(MB_DELAY_MS * Math.pow(2, attempt))
    }
  }
  throw new MusicBrainzUnavailable(`MusicBrainz did not answer: ${url}`)
}

/** As mbFetchStrict, but null whether the entity is missing or MusicBrainz did not answer. */
async function mbFetch<T>(url: string): Promise<T | null> {
  try { return await mbFetchStrict<T>(url) } catch (e) { if (e instanceof MusicBrainzUnavailable) return null; throw e }
}

export type MBArtistCredit = {
  name: string
  joinphrase: string
  artist: { id: string; name: string; 'sort-name': string }
}

export type MBReleaseGroup = {
  id: string
  title: string
  'primary-type'?: string
  'secondary-types'?: string[]
  'first-release-date'?: string
  'artist-credit': MBArtistCredit[]
}

export type MBRelease = {
  id: string
  title: string
  date: string
  country: string
  'track-count': number
  'release-group': { id: string }
}

export type MBRecording = {
  id: string
  title: string
  length?: number
  isrcs?: string[]
  'artist-credit'?: MBArtistCredit[]
  releases?: Array<{
    id: string
    title: string
    'release-group'?: { id: string }
    'track-count'?: number
    media?: Array<{
      'track-count': number
      tracks?: Array<{
        number: string
        position: number
        recording?: { id: string }
      }>
    }>
  }>
}

export type SpotifyAlbumResolution = {
  releaseMbid: string | null
  releaseGroupMbid: string | null
  confidence: 'exact' | 'inferred' | 'unresolved'
}

/** Null when MusicBrainz has no such release group; throws MusicBrainzUnavailable when it did not answer. */
export async function fetchReleaseGroup(mbid: string): Promise<MBReleaseGroup | null> {
  await delay(MB_DELAY_MS)
  return mbFetchStrict<MBReleaseGroup>(
    `${MB_BASE}/release-group/${mbid}?inc=artist-credits&fmt=json`
  )
}

/** Null when MusicBrainz has no such release; throws MusicBrainzUnavailable when it did not answer. */
export async function fetchRelease(mbid: string): Promise<MBRelease | null> {
  await delay(MB_DELAY_MS)
  return mbFetchStrict<MBRelease>(
    `${MB_BASE}/release/${mbid}?inc=release-groups&fmt=json`
  )
}

export async function fetchRecordingWithCredits(
  mbid: string
): Promise<{ recording: MBRecording; credits: MBArtistCredit[] } | null> {
  await delay(MB_DELAY_MS)
  const recording = await mbFetch<MBRecording>(
    `${MB_BASE}/recording/${mbid}?inc=artist-credits+isrcs+releases+media&fmt=json`
  )
  if (!recording) return null
  const credits = recording['artist-credit'] ?? []
  return { recording, credits }
}

/** Recording search. Null when the service did not answer; an empty list when nothing matched. */
export async function searchRecordings(query: string): Promise<SearchRecording[] | null> {
  await delay(MB_DELAY_MS)
  const data = await mbFetch<{ recordings?: SearchRecording[] }>(
    `${MB_BASE}/recording?query=${encodeURIComponent(query)}&limit=50&fmt=json`
  )
  return data ? data.recordings ?? [] : null
}

/** Null when MusicBrainz links nothing to the album; throws MusicBrainzUnavailable when it did not answer. */
export async function resolveSpotifyAlbumId(
  spotifyAlbumId: string
): Promise<SpotifyAlbumResolution | null> {
  await delay(MB_DELAY_MS)
  const url = `https://open.spotify.com/album/${spotifyAlbumId}`
  const data = await mbFetchStrict<{
    relations?: Array<{
      'target-type': string
      release?: { id: string; 'release-group'?: { id: string } }
      'release-group'?: { id: string }
    }>
  }>(`${MB_BASE}/url?resource=${encodeURIComponent(url)}&inc=release-rels+release-group-rels&fmt=json`)

  if (!data || !data.relations) return null

  const releaseRel = data.relations.find(r => r['target-type'] === 'release' && r.release)
  if (releaseRel?.release) {
    return {
      releaseMbid: releaseRel.release.id,
      releaseGroupMbid: releaseRel.release['release-group']?.id ?? null,
      confidence: 'exact',
    }
  }

  const rgRel = data.relations.find(r => r['target-type'] === 'release_group' && r['release-group'])
  if (rgRel?.['release-group']) {
    return {
      releaseMbid: null,
      releaseGroupMbid: rgRel['release-group'].id,
      confidence: 'inferred',
    }
  }

  return null
}

export interface SearchArtist { id: string; name: string; score: number; aliases?: Array<{ name: string }>; tags?: Array<{ name: string; count: number }> }

/** Artists matching a search, best first, with their tags; null when MusicBrainz did not answer. */
export async function searchArtists(query: string): Promise<SearchArtist[] | null> {
  await delay(MB_DELAY_MS)
  const data = await mbFetch<{ artists?: SearchArtist[] }>(
    `${MB_BASE}/artist?query=${encodeURIComponent(query)}&limit=100&fmt=json`
  )
  return data ? data.artists ?? [] : null
}
