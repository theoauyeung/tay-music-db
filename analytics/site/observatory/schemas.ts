/**
 * What each Observatory model hands to the site. PRELIMINARY (version 1): no
 * model exists yet, so fields may still change when the first one is built.
 *
 * MIRROR of analytics/models/observatory/contracts.py. Both are checked against
 * analytics/tests/fixtures/observatory-sample.json. Change them together.
 *
 * Dates are 'YYYY-MM-DD' in the archive timezone. Weeks start on Monday.
 * Minutes are estimated listening time, divided between credited artists as on
 * the rest of the site, so they add up and are never shown as play counts.
 */
export const SCHEMA_VERSION = 1

export type Feature = 'obsession_analysis' | 'musical_universe' | 'wrapped_forecast' | 'listening_states'

/** An estimate with its uncertainty. `level` is the share covered, e.g. 0.8. */
export interface Interval { estimate: number; low: number; high: number; level: number }

// ─── 1. Anatomy of an Obsession ──────────────────────────────────────────────

/** `plays` is observed; `fitted` is the model's curve, null where it has none. */
export interface EpisodeWeek { week: string; plays: number; fitted: number | null }

export interface Episode {
  id: string
  entity_type: 'track' | 'artist'
  entity_id: string
  name: string
  artist_name: string
  image_url: string | null
  discovered_on: string
  peak_week: string
  /** null while the obsession is still going on */
  ended_on: string | null
  peak_plays: number
  total_plays: number
  duration_days: number
  /** Days from the peak until plays halve; null when it cannot be estimated. */
  half_life_days: Interval | null
  /** Weeks in which listening clearly returned after a decline. */
  resurgences: string[]
  weekly: EpisodeWeek[]
}

export interface ObsessionResult { episodes: Episode[] }

// ─── 2. Musical Universe ─────────────────────────────────────────────────────

export type NetworkKind = 'collaboration' | 'session' | 'similarity'

export interface UniverseArtist {
  artist_id: string
  name: string
  image_url: string | null
  minutes: number
  plays: number
  first_heard: string
}

/** x and y run from 0 to 1. `community_id` is null for artists in no community. */
export interface NetworkNode { artist_id: string; x: number; y: number; community_id: string | null; centrality: number }
export interface NetworkEdge { source: string; target: string; weight: number }

export interface Community {
  community_id: string
  /** Written by hand after review; null until then. */
  label: string | null
  defining_artists: string[]
  share_of_minutes: number
}

export interface Network { kind: NetworkKind; nodes: NetworkNode[]; edges: NetworkEdge[]; communities: Community[] }
export interface UniverseResult { artists: UniverseArtist[]; networks: Network[] }

// ─── 3. Wrapped Forecast ─────────────────────────────────────────────────────

/** Cumulative minutes for the year. A day is either observed or projected, never both. */
export interface TrajectoryPoint {
  date: string
  observed: number | null
  projected: { estimate: number; low50: number; high50: number; low90: number; high90: number } | null
}

export interface RankedForecast {
  rank: number
  name: string
  artist_name: string | null
  image_url: string | null
  projected_minutes: Interval
  /** Rank by minutes today; null when not heard yet this year. */
  observed_rank: number | null
}

export interface ForecastSnapshot { as_of: string; projected_minutes: Interval; leader: string; leader_probability: number }

export interface ForecastResult {
  year: number
  as_of: string
  observed_minutes: number
  projected_minutes: Interval
  trajectory: TrajectoryPoint[]
  /** Probability of finishing the year first. May add up to less than 1: the rest is everyone else. */
  number_one: Array<{ artist_id: string; name: string; image_url: string | null; probability: number }>
  rankings: { artists: RankedForecast[]; songs: RankedForecast[]; albums: RankedForecast[] }
  snapshots: ForecastSnapshot[]
}

// ─── 4. Listening State Detection ────────────────────────────────────────────

export interface ListeningState {
  state_id: string
  /** Written by hand after review; null until then. */
  label: string | null
  description: string | null
  share_of_weeks: number
  average_weeks: number
  /** Distance from the archive's own average, in standard deviations. */
  profile: Array<{ feature: string; z: number }>
  artists: Array<{ name: string; image_url: string | null }>
  albums: Array<{ name: string; artist_name: string; image_url: string | null }>
}

export interface StatesResult {
  states: ListeningState[]
  current: { state_id: string; probability: number; since: string }
  /** One entry per week: the most likely state and how sure the model is. */
  timeline: Array<{ week: string; state_id: string; probability: number }>
  /** transitions[i][j]: chance that state i is followed by state j the next week. Order of `states`. */
  transitions: number[][]
}

// ─── Envelope ────────────────────────────────────────────────────────────────

export interface ResultByFeature {
  obsession_analysis: ObsessionResult
  musical_universe: UniverseResult
  wrapped_forecast: ForecastResult
  listening_states: StatesResult
}

export interface Envelope<F extends Feature = Feature> {
  schema_version: number
  feature: F
  /** true for invented data. The Observatory page refuses these. */
  simulated: boolean
  generated_at: string
  data_start: string
  data_end: string
  model: { name: string; version: string }
  validation: { passed: boolean; checks: Array<{ name: string; value: number; required: number; passed: boolean }> }
  result: ResultByFeature[F]
}

export type Results = { [F in Feature]?: Envelope<F> }

/** A stored result the live page may show: right model and version, real data, validated. */
export function publishable<F extends Feature>(feature: F, raw: unknown): Envelope<F> | null {
  const e = raw as Envelope<F> | null
  if (!e || typeof e !== 'object' || !e.result) return null
  const ok = e.schema_version === SCHEMA_VERSION && e.feature === feature
    && e.simulated === false && e.validation?.passed === true
  return ok ? e : null
}

/**
 * Results for the live page. Nothing is published yet: a model's result can so far
 * only be looked at on your own computer, by naming the folder it was written to:
 *   OBSERVATORY_LOCAL=data/my_spotify_data/derived npm run dev
 * There, a result that failed its test is shown too, marked as a draft. See docs/observatory-roadmap.md.
 */
export async function loadResults(): Promise<Results> {
  const folder = process.env.OBSERVATORY_LOCAL
  if (!folder) return {}
  const { localResults } = await import('./local')
  return localResults(folder)
}
