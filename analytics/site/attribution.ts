/**
 * Role-aware artist attribution.
 *
 * Decides, per track, what each credited artist did (primary, featured, or a
 * contributor who gets no listening credit) and how a play is divided between
 * them. Pure functions; loading lives in attribution-data.ts.
 *
 * MIRRORED in analytics/models/lib/attribution.py (rotation and eras run in Python).
 * analytics/tests/fixtures/attribution-cases.json is run against both: change them together.
 *
 * Evidence, strongest first:
 *   - Spotify's ordered artist list for the track: who is credited at all.
 *   - MusicBrainz recording credits: order and join phrases ("feat.", "&").
 *   - The title ("feat. X", "From <soundtrack>").
 *   - Spotify's release artists: separates co-primary from guest when neither
 *     of the above does. Release-level credits never add an artist.
 */

export type ArtistRole = 'primary' | 'featured' | 'contributor'

export interface AttributionConfig {
  /**
   * normalized:  one play = one credit, split between primary and featured artists.
   * independent: each role earns a fixed credit, so a play can add up to more than one.
   */
  scheme: 'normalized' | 'independent'
  /** normalized: share of a play that goes to the featured artists together. */
  featuredShare: number
  /** independent: credit per artist by role. A solo artist always earns 1. */
  independent: { primary: number; coPrimary: number; featured: number }
}

/** Provisional weights, chosen to agree with one Spotify Wrapped top five: Spotify does not publish its own. See docs/attribution-weights-research.md. */
export const DEFAULT_ATTRIBUTION: AttributionConfig = {
  scheme: 'normalized',
  featuredShare: 0.1,
  independent: { primary: 1, coPrimary: 1, featured: 0.25 },
}

const unit = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : fallback

/** Validate the stored config value; anything missing or out of range falls back. */
export function parseAttributionConfig(raw: unknown): AttributionConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const ind = (r.independent && typeof r.independent === 'object' ? r.independent : {}) as Record<string, unknown>
  const d = DEFAULT_ATTRIBUTION
  return {
    scheme: r.scheme === 'independent' || r.scheme === 'normalized' ? r.scheme : d.scheme,
    featuredShare: unit(r.featuredShare, d.featuredShare),
    independent: {
      primary: unit(ind.primary, d.independent.primary),
      coPrimary: unit(ind.coPrimary, d.independent.coPrimary),
      featured: unit(ind.featured, d.independent.featured),
    },
  }
}

export interface MbCredit { mbid: string | null; name: string; join: string | null }
export interface SpotifyCredits {
  artists: Array<{ id: string | null; name: string }>
  releaseArtists: string[]
}
export interface TrackEvidence {
  title: string
  /** The submitted artist string, used only when there is no structured credit. */
  artistName: string
  artistMbid: string | null
  mb: MbCredit[]
  spotify: SpotifyCredits | null
}
export interface RoleCredit { mbid: string | null; spotifyId: string | null; name: string; role: ArtistRole }

// ─── Names ───────────────────────────────────────────────────────────────────

const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
/** Case, accent and punctuation insensitive: "J.I.D." = "JID". */
export const normName = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '') || fold(s).trim()
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** "Syd" and "Syd Bennett". Only ever compared within one track's credits. */
function sameByWords(a: string, b: string): boolean {
  const x = words(a), y = words(b)
  if (!x.length || !y.length) return false
  const [small, big] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)]
  return small.every(w => big.has(w))
}

const FEATURE = /(?:^|[^\p{L}\p{N}])(?:feat|ft|featuring)(?:[^\p{L}\p{N}]|$)/iu
const TITLE_FEATURE = /[([]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]|\s(?:feat\.?|ft\.?|featuring)\s+(.+)$/i
const TITLE_SOURCE = /(?:[-–—(]\s*)(?:music\s+)?from\s+(.+)$/i

function titleFeatureText(title: string): string | null {
  const m = TITLE_FEATURE.exec(title)
  return m ? (m[1] ?? m[2]).trim() : null
}

const featureParts = (text: string | null) => text?.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean) ?? []

function namedInFeature(text: string | null, name: string): boolean {
  if (!text) return false
  const n = normName(name)
  if (featureParts(text).some(p => normName(p) === n || sameByWords(p, name))) return true
  return n.length >= 6 && normName(text).includes(n)
}

/** "The Hunger Games" on "… - From The Hunger Games: …" is the film, not a performer. */
function isTitleSource(title: string, name: string): boolean {
  const m = TITLE_SOURCE.exec(title)
  return !!m && normName(m[1]).startsWith(normName(name))
}

// ─── Roles ───────────────────────────────────────────────────────────────────

function spotifyRole(i: number, name: string, e: TrackEvidence, feature: string | null): ArtistRole {
  if (i === 0) return 'primary'
  if (isTitleSource(e.title, name)) return 'contributor'
  if (namedInFeature(feature, name)) return 'featured'
  const release = (e.spotify?.releaseArtists ?? []).map(normName)
  const leadIsReleaseArtist = release.includes(normName(e.spotify!.artists[0].name))
  return leadIsReleaseArtist && !release.includes(normName(name)) ? 'featured' : 'primary'
}

export function resolveRoles(e: TrackEvidence): RoleCredit[] {
  const feature = titleFeatureText(e.title)
  const sp = e.spotify?.artists.filter(a => a.name) ?? []

  if (e.mb.length > 0) {
    let afterFeature = false
    const out: RoleCredit[] = e.mb.map((c, i) => {
      const role: ArtistRole = i > 0 && (afterFeature || namedInFeature(feature, c.name)) ? 'featured' : 'primary'
      if (c.join && FEATURE.test(c.join)) afterFeature = true
      return { mbid: c.mbid, spotifyId: null, name: c.name, role }
    })
    if (sp.length === 0) {
      // Without Spotify's list, a guest list in the title serves: it is Spotify's
      // own. Only when each guest it names was found, so an alias excludes nobody.
      const guests = featureParts(feature)
      const found = (p: string) => out.some((c, i) => i > 0 && (normName(p) === normName(c.name) || sameByWords(p, c.name)))
      if (guests.length > 0 && guests.every(found)) {
        for (const c of out) if (c.role === 'featured' && !namedInFeature(feature, c.name)) c.role = 'contributor'
      }
      return out
    }

    // Pair the two lists: exact names first, then whole-word overlaps.
    const matched = new Map<number, number>() // Spotify index → MB index
    const used = new Set<number>()
    for (const same of [(a: string, b: string) => normName(a) === normName(b), sameByWords]) {
      sp.forEach((s, si) => {
        if (matched.has(si)) return
        const mi = out.findIndex((c, i) => !used.has(i) && same(s.name, c.name))
        if (mi >= 0) { matched.set(si, mi); used.add(mi) }
      })
    }
    for (const [si, mi] of matched) { out[mi].spotifyId = sp[si].id; out[mi].name = sp[si].name }

    const spLeft = sp.map((_, i) => i).filter(i => !matched.has(i))
    const mbLeft = out.map((_, i) => i).filter(i => !used.has(i))
    if (matched.size > 0 && spLeft.length === 0) {
      // Every Spotify artist is accounted for, so whoever is left is someone
      // Spotify does not credit (backing vocals, session players). The lead and
      // anyone named in the title keep their credit.
      for (const i of mbLeft) if (i > 0 && !namedInFeature(feature, out[i].name)) out[i].role = 'contributor'
    } else if (matched.size > 0 && mbLeft.length === 0) {
      for (const i of spLeft) {
        const role = spotifyRole(i, sp[i].name, e, feature)
        out.push({ mbid: null, spotifyId: sp[i].id, name: sp[i].name, role })
      }
    }
    // Leftovers on both sides may be one artist under two names: exclude nobody.
    return out
  }

  if (sp.length > 0) {
    return sp.map((a, i) => ({
      mbid: i === 0 ? e.artistMbid : null, spotifyId: a.id, name: a.name, role: spotifyRole(i, a.name, e, feature),
    }))
  }

  // No structured credit. Never split on commas or "&": they occur in names.
  const parts = e.artistName.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)
  const out: RoleCredit[] = [{ mbid: e.artistMbid, spotifyId: null, name: parts[0] || e.artistName, role: 'primary' }]
  const guest = parts[1] ?? (feature && !/,|&|\band\b/i.test(feature) ? feature : null)
  if (guest && normName(guest) !== normName(out[0].name)) out.push({ mbid: null, spotifyId: null, name: guest, role: 'featured' })
  return out
}

// ─── Weights ─────────────────────────────────────────────────────────────────

/** Credit per artist for one play, in the order given. */
export function creditWeights(roles: ArtistRole[], cfg: AttributionConfig): number[] {
  const primary = roles.filter(r => r === 'primary').length
  const featured = roles.filter(r => r === 'featured').length
  if (cfg.scheme === 'independent') {
    const lead = primary > 1 ? cfg.independent.coPrimary : featured > 0 ? cfg.independent.primary : 1
    return roles.map(r => (r === 'primary' ? lead : r === 'featured' ? cfg.independent.featured : 0))
  }
  const toFeatured = featured === 0 ? 0 : primary === 0 ? 1 : cfg.featuredShare
  return roles.map(r => (r === 'primary' ? (1 - toFeatured) / primary : r === 'featured' ? toFeatured / featured : 0))
}

// ─── Catalogue: evidence shared between plays of the same track ──────────────

export interface AttributionListen {
  id: string
  listened_at?: string
  track_name: string
  artist_name: string
  artist_mbid: string | null
  recording_mbid: string | null
  sp_names?: string[] | null
  sp_ids?: string[] | null
  sp_release?: string[] | null
}
export interface RecordingCredit { entity_mbid: string; artist_mbid: string | null; credited_name: string; join_phrase: string | null; position: number }

/** One artist on one play. `share` always adds up to 1 per play; `credit` need not (independent scheme). */
export interface CreditRow {
  listen_id: string
  artist_key: string
  artist_mbid: string | null
  artist_name: string
  role: ArtistRole
  credit: number
  share: number
}

export interface Catalogue {
  mbByRecording: Map<string, MbCredit[]>
  spotifyByRecording: Map<string, SpotifyCredits>
  spotifyByTitle: Map<string, SpotifyCredits>
  recordingByTitle: Map<string, string>
  mbidBySpotify: Map<string, string>
  spotifyByMbid: Map<string, string>
  mbidByName: Map<string, string>
  nameBySpotify: Map<string, string>
}

const titleKey = (title: string, artist: string) => `${normName(title)}|${normName(artist)}`
const spotifyIdOf = (v: string | null | undefined) => v?.split(/[/:]/).pop()?.split('?')[0] || null

function ownSpotify(l: AttributionListen): SpotifyCredits | null {
  const names = l.sp_names ?? []
  if (names.length === 0) return null
  const ids = l.sp_ids?.length === names.length ? l.sp_ids : []
  return { artists: names.map((name, i) => ({ id: spotifyIdOf(ids[i]), name })), releaseArtists: l.sp_release ?? [] }
}

const setOnce = <K, V>(m: Map<K, V>, k: K, v: V) => { if (!m.has(k)) m.set(k, v) }

/**
 * Index every known play so that a play with thin metadata (a Last.fm import)
 * is attributed exactly like a fully described play of the same track, and so
 * that one artist under two MusicBrainz IDs or none is counted once.
 * `listens` must be in a stable order.
 */
export function buildCatalogue(listens: AttributionListen[], recordingCredits: RecordingCredit[]): Catalogue {
  const c: Catalogue = {
    mbByRecording: new Map(), spotifyByRecording: new Map(), spotifyByTitle: new Map(), recordingByTitle: new Map(),
    mbidBySpotify: new Map(), spotifyByMbid: new Map(), mbidByName: new Map(), nameBySpotify: new Map(),
  }
  for (const r of [...recordingCredits].sort((a, b) => a.position - b.position)) {
    const list = c.mbByRecording.get(r.entity_mbid) ?? []
    list.push({ mbid: r.artist_mbid, name: r.credited_name, join: r.join_phrase })
    c.mbByRecording.set(r.entity_mbid, list)
  }
  for (const l of listens) {
    const sp = ownSpotify(l)
    if (sp) {
      if (l.recording_mbid) setOnce(c.spotifyByRecording, l.recording_mbid, sp)
      setOnce(c.spotifyByTitle, titleKey(l.track_name, l.artist_name), sp)
      setOnce(c.spotifyByTitle, titleKey(l.track_name, sp.artists[0].name), sp)
    }
    if (l.recording_mbid) {
      setOnce(c.recordingByTitle, titleKey(l.track_name, l.artist_name), l.recording_mbid)
      if (sp) setOnce(c.recordingByTitle, titleKey(l.track_name, sp.artists[0].name), l.recording_mbid)
    }
  }

  // Which MusicBrainz artist is this Spotify artist? Learned from tracks both
  // describe; the most frequent pairing wins, then the lower ID.
  const pairs = new Map<string, Map<string, number>>()
  const names = new Map<string, Set<string>>()
  for (const l of listens) {
    for (const r of resolveRoles(evidenceFor(l, c))) {
      if (r.spotifyId) setOnce(c.nameBySpotify, r.spotifyId, r.name)
      if (!r.mbid) continue
      names.set(normName(r.name), (names.get(normName(r.name)) ?? new Set()).add(r.mbid))
      if (!r.spotifyId) continue
      const m = pairs.get(r.spotifyId) ?? new Map<string, number>()
      m.set(r.mbid, (m.get(r.mbid) ?? 0) + 1)
      pairs.set(r.spotifyId, m)
    }
  }
  for (const [sid, m] of pairs) {
    c.mbidBySpotify.set(sid, [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0])
    for (const mbid of m.keys()) setOnce(c.spotifyByMbid, mbid, sid)
  }
  for (const [name, ids] of names) {
    const canonical = new Set([...ids].map(id => canonicalMbid(id, c)))
    if (canonical.size === 1) c.mbidByName.set(name, [...canonical][0])
  }
  return c
}

function canonicalMbid(mbid: string, c: Catalogue): string {
  const sid = c.spotifyByMbid.get(mbid)
  return (sid && c.mbidBySpotify.get(sid)) || mbid
}

function evidenceFor(l: AttributionListen, c: Catalogue): TrackEvidence {
  const key = titleKey(l.track_name, l.artist_name)
  const recording = l.recording_mbid ?? c.recordingByTitle.get(key) ?? null
  return {
    title: l.track_name,
    artistName: l.artist_name,
    artistMbid: l.artist_mbid,
    mb: (recording && c.mbByRecording.get(recording)) || [],
    spotify: ownSpotify(l) ?? (recording ? c.spotifyByRecording.get(recording) : undefined) ?? c.spotifyByTitle.get(key) ?? null,
  }
}

const ROLE_ORDER: ArtistRole[] = ['primary', 'featured', 'contributor']

/** Resolve roles and divide each play. Every play yields at least one primary artist. */
export function attributeListens(listens: AttributionListen[], c: Catalogue, cfg: AttributionConfig): CreditRow[] {
  const out: CreditRow[] = []
  for (const l of listens) {
    const byArtist = new Map<string, Omit<CreditRow, 'credit' | 'share'>>()
    for (const r of resolveRoles(evidenceFor(l, c))) {
      const mbid = r.mbid ? canonicalMbid(r.mbid, c)
        : (r.spotifyId && c.mbidBySpotify.get(r.spotifyId)) || c.mbidByName.get(normName(r.name)) || null
      const key = mbid ?? `name:${normName(r.name)}`
      const sid = r.spotifyId ?? (mbid ? c.spotifyByMbid.get(mbid) : undefined)
      const seen = byArtist.get(key)
      if (seen) {
        if (ROLE_ORDER.indexOf(r.role) < ROLE_ORDER.indexOf(seen.role)) seen.role = r.role
        continue
      }
      byArtist.set(key, { listen_id: l.id, artist_key: key, artist_mbid: mbid, artist_name: (sid && c.nameBySpotify.get(sid)) || r.name, role: r.role })
    }
    const rows = [...byArtist.values()]
    const weights = creditWeights(rows.map(r => r.role), cfg)
    const total = weights.reduce((s, w) => s + w, 0)
    rows.forEach((r, i) => out.push({ ...r, credit: weights[i], share: total > 0 ? weights[i] / total : 0 }))
  }
  return out
}
