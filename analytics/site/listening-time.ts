/**
 * Estimated listening time.
 *
 * We never observe actual playback time for ListenBrainz listens, only that a
 * track was played and when playback ended (listened_at marks the END of
 * playback for Spotify-sourced listens; verified against the data on
 * 2026-12-17). The estimate per listen is:
 *
 *   1. its duration: listens.duration_ms (from the submission), else
 *      tracks.duration_ms (MusicBrainz), else the period's average known
 *      duration (imputed), else DEFAULT_TRACK_MS;
 *   2. capped at the time since the previous listen ended, because a track
 *      cannot have played longer than that. This catches skips and restarts.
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
}

export interface ListenDuration { ms: number; known: boolean; capped: boolean; unmeasured: boolean }

export interface DurationEstimate {
  byId: Map<string, ListenDuration>
  totalMs: number
  imputedMs: number
  coverage: number       // 0–1, share of listens with a known duration
  cappedListens: number
  unmeasuredMs: number   // minutes that may not have been played (see above)
}

export function estimateListenDurations(
  listens: DurationListen[],
  trackDurations: Record<string, number | null | undefined>,
  previousListenedAt: string | null,
): DurationEstimate {
  const sorted = [...listens].sort((a, b) => a.listened_at.localeCompare(b.listened_at))
  const knownOf = (l: DurationListen) => {
    const d = (l.duration_ms && l.duration_ms > 0 ? l.duration_ms : null)
      ?? (l.recording_mbid ? trackDurations[l.recording_mbid] : null)
    return d && d > 0 ? d : null
  }

  let knownSum = 0, knownCount = 0
  for (const l of sorted) { const d = knownOf(l); if (d) { knownSum += d; knownCount++ } }
  const fallback = knownCount > 0 ? Math.round(knownSum / knownCount) : DEFAULT_TRACK_MS

  const byId = new Map<string, ListenDuration>()
  let totalMs = 0, imputedMs = 0, cappedListens = 0, unmeasuredMs = 0
  let prev = previousListenedAt ? new Date(previousListenedAt).getTime() : null
  for (const l of sorted) {
    const known = knownOf(l)
    let ms = known ?? fallback
    const end = new Date(l.listened_at).getTime()
    let capped = false, unmeasured = prev == null
    if (prev != null) {
      const gap = end - prev
      if (gap >= 0 && gap < ms) { ms = gap; capped = true; cappedListens++ }
      else if (gap - ms > UNMEASURED_IDLE_MS) unmeasured = true
    }
    prev = end
    byId.set(l.id, { ms, known: known != null, capped, unmeasured })
    totalMs += ms
    if (known == null) imputedMs += ms
    if (unmeasured) unmeasuredMs += ms
  }

  return {
    byId,
    totalMs,
    imputedMs,
    coverage: sorted.length ? knownCount / sorted.length : 0,
    cappedListens,
    unmeasuredMs,
  }
}

// ─── Skips ───────────────────────────────────────────────────────────────────

/**
 * A play counts as a listen only if it ran at least this long by the estimate
 * above, as in Spotify Wrapped ("a song counts once you've played it for more
 * than 30 seconds"). Shorter plays are skips: left out of plays, minutes,
 * rankings and rotation, but kept in the database, and still used as the end of
 * the previous play when the next one is measured. A play that cannot be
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
  const { byId } = estimateListenDurations(listens, trackDurations, null)
  return new Set([...byId].filter(([, d]) => d.ms < minMs).map(([id]) => id))
}

/** The estimate restricted to the plays not in `drop`, with totals, coverage and caps recomputed. */
export function withoutPlays(estimate: DurationEstimate, drop: Set<string>): DurationEstimate {
  const byId = new Map([...estimate.byId].filter(([id]) => !drop.has(id)))
  let totalMs = 0, imputedMs = 0, known = 0, cappedListens = 0, unmeasuredMs = 0
  for (const d of byId.values()) {
    totalMs += d.ms
    if (d.known) known++; else imputedMs += d.ms
    if (d.capped) cappedListens++
    if (d.unmeasured) unmeasuredMs += d.ms
  }
  return { byId, totalMs, imputedMs, coverage: byId.size ? known / byId.size : 0, cappedListens, unmeasuredMs }
}
