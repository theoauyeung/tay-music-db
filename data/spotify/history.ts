/**
 * Spotify history: pure functions, used by the browser and the server.
 *
 * The browser reads the export and sends only what the archive needs, in small
 * batches. Spotify's files also hold IP addresses, country and device, which
 * never leave the computer, and are too large for one upload.
 */
import { songTitle } from '@/analytics/site/song-title'
import { normName } from '@/analytics/site/attribution'
import type { HistoryStream, SpotifyHistoryRecord } from './types'

export const BATCH_SIZE = 1000

export const isHistoryFile = (name: string) => /^Streaming_History_Audio_.*\.json$/i.test(name)

/** Null for podcasts, videos without a track, private sessions and malformed rows. */
export function slimRecord(r: SpotifyHistoryRecord): HistoryStream | null {
  if (r.episode_name || r.episode_show_name || r.incognito_mode) return null
  if (!r.master_metadata_track_name || !r.master_metadata_album_artist_name) return null
  if (!Number.isFinite(Date.parse(r.ts)) || !(r.ms_played > 0)) return null
  return {
    ts: r.ts, ms: Math.round(r.ms_played),
    track: r.master_metadata_track_name, artist: r.master_metadata_album_artist_name, album: r.master_metadata_album_album_name ?? null,
    uri: r.spotify_track_uri ?? null, start: r.reason_start ?? null, end: r.reason_end ?? null, skipped: r.skipped ?? null,
  }
}

const seconds = (ts: string) => Math.floor(Date.parse(ts) / 1000)
export const trackIdOf = (uri: string | null) => /^spotify:track:([A-Za-z0-9]+)$/.exec(uri ?? '')?.[1] ?? null

/** The same stream always gets the same key, so importing twice adds nothing. */
export const historyKey = (s: HistoryStream) =>
  `sp:${seconds(s.ts)}:${trackIdOf(s.uri) ?? `${normName(s.artist)}|${normName(s.track)}`}`

/** Sorted by time, without duplicates (Spotify's yearly files overlap), cut into batches. */
export function toBatches(records: SpotifyHistoryRecord[], size = BATCH_SIZE): { batches: HistoryStream[][]; total: number; left: number } {
  const unique = new Map<string, HistoryStream>()
  for (const r of records) {
    const s = slimRecord(r)
    if (s) unique.set(historyKey(s), s)
  }
  const all = [...unique.values()].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts))
  const batches: HistoryStream[][] = []
  for (let i = 0; i < all.length; i += size) batches.push(all.slice(i, i + size))
  return { batches, total: all.length, left: records.length - all.length }
}

export interface StoredPlay { id: string; listened_at: string; track_name: string; spotify_track_id: string | null }
export interface TimedStream { ts: string; ms: number; track: string; trackId: string | null }

/** Clocks of the two sources may differ by this much. */
export const TOLERANCE_S = 10
/** Last.fm sometimes logs the start of a play this much too early (60 and 73 s seen in December 2026). */
export const EARLY_START_S = 120
const COUNTS_MS = 30_000

/**
 * Pair streams with plays already stored: same track, and the play was logged
 * when the stream ended (ListenBrainz's Spotify importer) or started (scrobblers).
 * A start logged too early is matched last, and only to a stream long enough to
 * count: skipping through songs leaves many short streams of the same track.
 * `early` false leaves these out. One to one, best match first. Returns stream
 * index → stored play.
 */
export function matchStreams(streams: TimedStream[], stored: StoredPlay[], early = true): Map<number, StoredPlay> {
  const byTime = stored.map(p => ({ p, at: Date.parse(p.listened_at) / 1000, title: songTitle(p.track_name) })).sort((a, b) => a.at - b.at)
  const firstAt = (t: number) => {
    let lo = 0, hi = byTime.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (byTime[mid].at < t) lo = mid + 1; else hi = mid }
    return lo
  }
  const found: Array<{ i: number; p: StoredPlay; rank: number }> = []
  streams.forEach((s, i) => {
    const end = Date.parse(s.ts) / 1000, title = songTitle(s.track)
    const start = end - s.ms / 1000
    const moments = [{ t: end, before: TOLERANCE_S }, { t: start, before: TOLERANCE_S }]
    if (early && s.ms >= COUNTS_MS) moments.push({ t: start, before: EARLY_START_S })
    moments.forEach(({ t, before }, kind) => {
      for (let k = firstAt(t - before); k < byTime.length && byTime[k].at <= t + TOLERANCE_S; k++) {
        const c = byTime[k]
        if ((s.trackId && c.p.spotify_track_id === s.trackId) || c.title === title) {
          found.push({ i, p: c.p, rank: kind * 1000 + Math.abs(c.at - t) })
        }
      }
    })
  })
  const out = new Map<number, StoredPlay>(), used = new Set<string>()
  for (const f of found.sort((a, b) => a.rank - b.rank || a.i - b.i)) {
    if (out.has(f.i) || used.has(f.p.id)) continue
    out.set(f.i, f.p)
    used.add(f.p.id)
  }
  return out
}
