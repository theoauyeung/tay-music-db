/**
 * Deezer artist photo provider.
 *
 * Terms of use: Deezer API is free for non-commercial applications.
 * Display content with attribution linking to the Deezer artist page.
 * Store URL references only — do not cache image binaries.
 * MB-verified matches: permanent cache. Name-matched: refresh every 30 days.
 *
 * API docs: https://developers.deezer.com/api/artist
 */

const DEEZER_BASE = 'https://api.deezer.com'
const UA = 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)'

export type MBRelation = { type: string; url?: { resource: string } }

export type DeezerArtistResult = {
  deezerId: string
  photoUrl: string
  attribution: string
  deezerArtistUrl: string
  confidence: 'verified' | 'name-match'
}

/** Detects the Deezer placeholder used for artists with no uploaded photo. */
export function isDeezerPlaceholder(url: string): boolean {
  // d41d8c… is the hash of an empty file: the grey silhouette
  return url.includes('/images/artist//') || url.includes('d41d8cd98f00b204e9800998ecf8427e')
}

/** Scales a Deezer CDN URL to the target size (default 1000×1000). */
export function scaleDeezerUrl(url: string, size = '1000x1000'): string {
  return url.replace(/\d+x\d+-[^/]+\.jpg$/, `${size}-000000-80-0-0.jpg`)
}

/** Extracts the Deezer artist numeric ID from MusicBrainz URL relations. */
export function extractDeezerIdFromMB(relations: MBRelation[]): string | null {
  const rel = relations.find(r => r.url?.resource.includes('deezer.com/artist/'))
  if (!rel?.url?.resource) return null
  const id = rel.url.resource.split('/artist/')[1]?.split('/')[0]
  return id ?? null
}

/** Fetches a Deezer artist photo by their numeric Deezer ID (identity already confirmed). */
export async function fetchDeezerArtistPhoto(
  deezerId: string,
  confidence: 'verified' | 'name-match'
): Promise<DeezerArtistResult | null> {
  try {
    const res = await fetch(`${DEEZER_BASE}/artist/${deezerId}`, {
      headers: { 'User-Agent': UA },
    })
    if (!res.ok) return null
    const data = await res.json() as {
      id: number; name: string
      picture_xl?: string; picture_big?: string
    }
    const rawUrl = data.picture_xl ?? data.picture_big
    if (!rawUrl || isDeezerPlaceholder(rawUrl)) return null
    const photoUrl = scaleDeezerUrl(rawUrl)
    return {
      deezerId,
      photoUrl,
      attribution: `Deezer / artist/${deezerId}`,
      deezerArtistUrl: `https://www.deezer.com/artist/${deezerId}`,
      confidence,
    }
  } catch { return null }
}

/**
 * Searches Deezer by artist name and returns the best match, or null if none
 * can be verified. Rejects placeholder images and ambiguous results.
 *
 * Identity verification: exact name match (case-insensitive) + non-placeholder photo.
 * Does NOT rely on fan count alone — also requires a real photo to be present.
 */
export async function findDeezerArtistByName(
  artistName: string
): Promise<DeezerArtistResult | null> {
  try {
    const url = `${DEEZER_BASE}/search/artist?q=${encodeURIComponent(artistName)}&limit=5`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return null
    const data = await res.json() as {
      data?: Array<{ id: number; name: string; picture_xl?: string; nb_album?: number }>
    }
    if (!data.data?.length) return null

    // Require exact name match (case-insensitive)
    const exact = data.data.find(a => a.name.toLowerCase() === artistName.toLowerCase())
    if (!exact) return null

    const rawUrl = exact.picture_xl
    if (!rawUrl || isDeezerPlaceholder(rawUrl)) return null

    const photoUrl = scaleDeezerUrl(rawUrl)
    const deezerId = String(exact.id)
    return {
      deezerId,
      photoUrl,
      attribution: `Deezer / artist/${deezerId}`,
      deezerArtistUrl: `https://www.deezer.com/artist/${deezerId}`,
      confidence: 'name-match',
    }
  } catch { return null }
}

/**
 * Main entry point. Priority:
 *   1. Deezer lookup via MB URL relation (confidence = 'verified')
 *   2. Deezer name search with exact match (confidence = 'name-match')
 *   3. null — caller falls back to Wikidata or placeholder
 */
export async function getDeezerArtistPhoto(
  artistName: string,
  mbRelations: MBRelation[]
): Promise<DeezerArtistResult | null> {
  const deezerId = extractDeezerIdFromMB(mbRelations)
  if (deezerId) {
    const result = await fetchDeezerArtistPhoto(deezerId, 'verified')
    if (result) return result
  }
  return findDeezerArtistByName(artistName)
}

/** An album by artist and title: its cover and Deezer's genre names. Undefined when Deezer did not answer, null when it has no such album. */
export async function findDeezerAlbum(artist: string, album: string, withGenres = false): Promise<{ cover: string | null; genres: string[] } | null | undefined> {
  const same = (a: string, b: string) => { const n = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, ''); return n(a) === n(b) || n(a).startsWith(n(b)) || n(b).startsWith(n(a)) }
  const get = async (path: string) => {
    const res = await fetch(`${DEEZER_BASE}${path}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) })
    const body = (res.ok ? await res.json() : null) as { error?: unknown } | null
    if (!body || body.error) throw new Error('Deezer did not answer')
    return body
  }
  try {
    const hits = await get(`/search/album?q=${encodeURIComponent(`${artist} ${album}`)}&limit=10`) as { data?: Array<{ id: number; title: string; cover_xl?: string; artist: { name: string } }> }
    const hit = hits.data?.find(a => same(a.artist.name, artist) && same(a.title, album))
    if (!hit) return null
    const genres = withGenres ? (await get(`/album/${hit.id}`) as { genres?: { data?: Array<{ name: string }> } }).genres?.data?.map(g => g.name) ?? [] : []
    return { cover: hit.cover_xl && !isDeezerPlaceholder(hit.cover_xl) ? scaleDeezerUrl(hit.cover_xl) : null, genres }
  } catch { return undefined }
}

/** The cover a song appears on, for soundtracks and singles an album search misses. Same artist and title only, brackets aside. */
export async function findDeezerSongCover(artist: string, title: string): Promise<string | null> {
  const short = (s: string) => s.replace(/\s*[([].*$/, '').replace(/ - .*$/, '')
  const plain = (s: string) => short(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '')
  try {
    const res = await fetch(`${DEEZER_BASE}/search/track?q=${encodeURIComponent(`${artist} ${short(title)}`)}&limit=10`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) })
    const body = (res.ok ? await res.json() : null) as { data?: Array<{ title: string; artist: { name: string }; album: { cover_xl?: string } }> } | null
    const hit = body?.data?.find(t => plain(t.artist.name) === plain(artist) && plain(t.title) === plain(title) && t.album.cover_xl && !isDeezerPlaceholder(t.album.cover_xl))
    return hit ? scaleDeezerUrl(hit.album.cover_xl!) : null
  } catch { return null }
}
