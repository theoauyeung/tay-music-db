import { songTitle } from './song-title'


/**
 * Estimated listening time.
 *
 * What a play's time means depends on where it came from (checked against
 * Spotify's own export on 2026-12-22):
 *
 *   - Spotify's connection logs a play when it ENDS. It ran its track length,
 *     capped at the time since the previous play ended.
 *   - Last.fm logs it when it STARTS. It ran its track length, capped at the
 *     time until the next play began.
 *   - A play found in an imported Spotify history has Spotify's own end and
 *     playing time. Those are used as they are.
 *
 * Track length is listens.duration_ms (from the submission), else
 * tracks.duration_ms (MusicBrainz), else the archive's average known length
 * (imputed), else DEFAULT_TRACK_MS. Many plays arrive through both connections;
 * the second copy is a double and runs 0 ms, so it is left out like a skip.
 *
 * `coverage` is the share of listens with a known duration; `imputedMs` is
 * the part of the total that came from imputation.
 *
 * A play is *unmeasured* when it is the first of all, or started more than
 * UNMEASURED_IDLE_MS after the previous play ended (the first after a break).
 * It counts its full length, but it may have been skipped at once, so
 * `unmeasuredMs` is how far the total could be too high from break plays.
 * Shorter pauses are left out of the figure, which keeps it to the clear case.
 */


export const DEFAULT_TRACK_MS = 210_000
/** Idle time before a play that makes it the first after a break. */
export const UNMEASURED_IDLE_MS = 60 * 60_000

export interface DurationListen {
  id: string
  listened_at: string
  duration_ms: number | null
  recording_mbid: string | null
  track_name?: string
  /** What submitted the play to ListenBrainz. */
  client?: string | null
  /** End and playing time from an imported Spotify history. */
  measured_ts?: string | null
  measured_ms?: number | null
}

/** Select list for what the estimate reads. */
export const DURATION_COLUMNS = 'id, listened_at, duration_ms, recording_mbid, track_name, '
  + 'client:raw_data->track_metadata->additional_info->>submission_client, '
  + 'measured_ts:raw_data->spotify_history->>ts, measured_ms:raw_data->spotify_history->ms'

export interface ListenDuration { ms: number; known: boolean; capped: boolean; unmeasured: boolean
  /** Spotify's own playing time, not an estimate. */
  measured: boolean }

export interface DurationEstimate {
  byId: Map<string, ListenDuration>
  totalMs: number
  imputedMs: number
  coverage: number       // 0–1, share of listens with a known duration
  cappedListens: number
  unmeasuredMs: number   // minutes that may not have been played (see above)
}

/** Clocks of the two connections may differ by this much. */
const CLOCK_MS = 10_000
/**
 * Spotify's connection reports an end late, usually 8 to 10 seconds after Last.fm
 * has logged the start of the next song (14 at most, December 2026). An end this
 * soon after a start belongs to the play before it.
 */
const LATE_END_MS = 15_000
/** Last.fm sometimes logs a start this much too early (see data/spotify/history.ts). */
const EARLY_START_MS = 120_000
/**
 * A song paused halfway is logged at its start and, much later, at its end. Both
 * are one play if nothing else happened in between, up to this long. Three years
 * of history, replayed as the two connections would report it, came out 4.6% above
 * Spotify without this and under 1% with it (2026-12-23).
 */
const PAUSED_MS = 3 * 60 * 60_000

const viaLastfm = (l: DurationListen) => /lastfm/i.test(l.client ?? '')
const measuredMs = (l: DurationListen) => (l.measured_ts && l.measured_ms != null ? Number(l.measured_ms) : null)

interface Span { l: DurationListen; start: number; end: number; ms: number; known: boolean; kind: 'measured' | 'start' | 'end' }

/** All plays in the order they happened: an end reported late goes before the start of the next song. */
const moment = (s: Span) => (s.kind === 'start' ? s.start + LATE_END_MS : s.end)
const inOrder = (spans: Span[]) => [...spans].sort((x, y) => moment(x) - moment(y) || (x.l.id < y.l.id ? -1 : 1))
const sameSong = (a: Span, b: Span) => !!a.l.track_name && !!b.l.track_name && songTitle(a.l.track_name) === songTitle(b.l.track_name)

/**
 * Ends that Spotify's connection reported in the middle of a play. One start is
 * followed by two ends of the same song and nothing else: the first too soon for
 * the song to have finished, the second too soon after it for another full play.
 * That is one play, and the last end is the real one. Without a start, or with an
 * unknown track length, nothing shows this and both ends stay.
 */
function findStrayEnds(spans: Span[]): Set<string> {
  const stray = new Set<string>(), events = inOrder(spans)
  let start: Span | null = null
  events.forEach((s, i) => {
    if (s.kind === 'start') { start = s; return }
    const next = events[i + 1]
    const unfinished = start && s.kind === 'end' && s.known && sameSong(start, s) && s.end - start.start < s.ms - LATE_END_MS
    if (unfinished && next && next.kind !== 'start' && !viaLastfm(next.l) && next.known && sameSong(s, next) && next.end - s.end < s.ms - LATE_END_MS) stray.add(s.l.id)
    else start = null
  })
  return stray
}

/**
 * Plays stored twice, once per connection: Last.fm logged the start, Spotify's
 * connection the end. Paired one to one, closest first, so a replay stays a
 * play. The copy Spotify measured is kept, else the one from Spotify.
 */
function findDoubles(all: Span[]): Set<string> {
  const doubles = findStrayEnds(all), spans = all.filter(s => !doubles.has(s.l.id))
  const others = new Map<string, Span[]>()
  for (const s of spans) {
    if (viaLastfm(s.l) || !s.l.track_name) continue
    const title = songTitle(s.l.track_name)
    others.set(title, [...(others.get(title) ?? []), s])
  }
  const pairs: Array<{ a: Span; b: Span; off: number }> = []
  for (const a of spans) {
    if (!viaLastfm(a.l) || !a.l.track_name) continue
    const at = new Date(a.l.listened_at).getTime()
    for (const b of others.get(songTitle(a.l.track_name)) ?? []) {
      if (a.kind === 'measured' && b.kind === 'measured') continue
      // A Last.fm play Spotify measured is compared by its real start
      const from = a.kind === 'measured' ? a.start : at
      if (from >= b.start - EARLY_START_MS && from <= Math.max(b.end - CLOCK_MS, b.start + CLOCK_MS)) pairs.push({ a, b, off: Math.abs(from - b.start) })
    }
  }
  const paired = new Set<string>()
  for (const { a, b } of pairs.sort((x, y) => x.off - y.off || (x.a.l.id < y.a.l.id ? -1 : 1))) {
    if (paired.has(a.l.id) || paired.has(b.l.id)) continue
    paired.add(a.l.id).add(b.l.id)
    doubles.add(a.kind === 'measured' ? b.l.id : a.l.id)
  }

  // Paused halfway, or reported late: a start and a later end of the same song, each
  // without a partner, are one play, also with other songs in between. A real second
  // play would have left a start and an end of its own. Five such pairs the export
  // could not settle were each confirmed as one play by the listener (2027-01-01).
  const waiting = new Map<string, Span[]>()
  for (const s of inOrder(spans.filter(x => !doubles.has(x.l.id) && !paired.has(x.l.id) && x.l.track_name))) {
    const title = songTitle(s.l.track_name!)
    if (s.kind === 'start') { waiting.set(title, [...(waiting.get(title) ?? []), s]); continue }
    if (viaLastfm(s.l)) continue
    const starts = waiting.get(title) ?? []
    let a = starts.at(-1)
    if (!a || s.start - a.start > PAUSED_MS) continue
    doubles.add(a.l.id)
    starts.pop()
    // Logged as started again before it could have finished: still the same play
    for (let b = starts.at(-1); b && s.known && a.start - b.start < s.ms - LATE_END_MS; b = starts.at(-1)) {
      doubles.add(b.l.id)
      starts.pop()
      a = b
    }
  }
  return doubles
}

export function estimateListenDurations(
  listens: DurationListen[],
  trackDurations: Record<string, number | null | undefined>,
  previousListenedAt: string | null,
): DurationEstimate {
  const knownOf = (l: DurationListen) => {
    const d = (l.duration_ms && l.duration_ms > 0 ? l.duration_ms : null)
      ?? (l.recording_mbid ? trackDurations[l.recording_mbid] : null)
    return d && d > 0 ? d : null
  }

  // A measured play holds the time it ran, which says nothing about track lengths
  let knownSum = 0, knownCount = 0
  for (const l of listens) { const d = measuredMs(l) == null ? knownOf(l) : null; if (d) { knownSum += d; knownCount++ } }
  const fallback = knownCount > 0 ? Math.round(knownSum / knownCount) : DEFAULT_TRACK_MS

  const spans = listens.map((l): Span => {
    const real = measuredMs(l), known = knownOf(l), ms = real ?? known ?? fallback
    const at = new Date(real != null ? l.measured_ts! : l.listened_at).getTime()
    return real == null && viaLastfm(l)
      ? { l, start: at, end: at + ms, ms, known: known != null, kind: 'start' }
      : { l, start: at - ms, end: at, ms, known: real != null || known != null, kind: real != null ? 'measured' : 'end' }
  })
  const doubles = findDoubles(spans)
  const sorted = inOrder(spans.filter(s => !doubles.has(s.l.id)))

  const byId = new Map<string, ListenDuration>()
  let prev = previousListenedAt ? new Date(previousListenedAt).getTime() : null
  sorted.forEach((s, i) => {
    let ms = s.ms, end = s.end
    if (s.kind === 'start') {
      // It ran until the next play began, or at the latest until that one ended
      const next = sorted[i + 1]
      const until = next ? (next.start >= s.start ? next.start : next.end) : Infinity
      ms = Math.min(ms, Math.max(0, until - s.start))
      end = s.start + ms
    } else if (s.kind === 'end' && prev != null) {
      ms = Math.min(ms, Math.max(0, s.end - prev))
    }
    const capped = ms < s.ms
    const idle = prev == null ? Infinity : (s.kind === 'start' ? s.start : s.end - ms) - prev
    byId.set(s.l.id, { ms, known: s.known, capped, measured: s.kind === 'measured', unmeasured: s.kind !== 'measured' && !capped && idle > UNMEASURED_IDLE_MS })
    prev = Math.max(prev ?? end, end)
  })
  for (const s of spans) if (doubles.has(s.l.id)) byId.set(s.l.id, { ms: 0, known: s.known, capped: true, unmeasured: false, measured: false })

  return summarise(byId)
}

// ─── Skips ───────────────────────────────────────────────────────────────────

/**
 * A play counts as a listen only if it ran at least this long by the estimate
 * above, as in Spotify Wrapped ("a song counts once you've played it for more
 * than 30 seconds"). Shorter plays are skips: left out of plays, minutes,
 * rankings and rotation, but kept in the database, and still used as the end of
 * the previous play when the next one is measured. Doubles are left out the same
 * way, but mark nothing. A play that cannot be
 * measured (the first after a break) counts. Mirrored in
 * analytics/models/lib/listening_time.py; analytics/tests/fixtures/skip-cases.json
 * is run against both.
 */
export const MIN_LISTEN_MS = 30_000
export const MIN_LISTEN_KEY = 'listens.min_ms_played'

/**
 * Ids of plays that ran less than `minMs`. `listens` must be the whole archive,
 * every source, so that each play is measured against the play before it.
 */
export function findSkips(
  listens: DurationListen[],
  trackDurations: Record<string, number | null | undefined>,
  minMs = MIN_LISTEN_MS,
): Set<string> {
  return skipsIn(estimateListenDurations(listens, trackDurations, null), minMs)
}

export const skipsIn = (estimate: DurationEstimate, minMs: number) =>
  new Set([...estimate.byId].filter(([, d]) => d.ms < minMs).map(([id]) => id))

function summarise(byId: Map<string, ListenDuration>): DurationEstimate {
  let totalMs = 0, imputedMs = 0, known = 0, cappedListens = 0, unmeasuredMs = 0
  for (const d of byId.values()) {
    totalMs += d.ms
    if (d.known) known++; else imputedMs += d.ms
    if (d.capped) cappedListens++
    if (d.unmeasured) unmeasuredMs += d.ms
  }
  return { byId, totalMs, imputedMs, coverage: byId.size ? known / byId.size : 0, cappedListens, unmeasuredMs }
}

/** The estimate restricted to these plays, with totals, coverage and caps recomputed. */
export function forPlays(estimate: DurationEstimate, ids: Iterable<string>): DurationEstimate {
  const byId = new Map<string, ListenDuration>()
  for (const id of ids) { const d = estimate.byId.get(id); if (d) byId.set(id, d) }
  return summarise(byId)
}

/** The estimate restricted to the plays not in `drop`. */
export const withoutPlays = (estimate: DurationEstimate, drop: Set<string>): DurationEstimate =>
  forPlays(estimate, [...estimate.byId.keys()].filter(id => !drop.has(id)))
