/**
 * What each Observatory model hands to the site.
 *
 * MIRROR of analytics/models/observatory/contracts.py. Both are checked against
 * analytics/tests/fixtures/observatory-sample.json. Change them together.
 *
 * Dates are 'YYYY-MM-DD' in the archive timezone. Weeks start on Monday.
 * Minutes are estimated listening time, divided between credited artists as on
 * the rest of the site, so they add up and are never shown as play counts.
 */
import type { GenreId } from '@/analytics/site/eras/taxonomy'

export const SCHEMA_VERSION = 1
/** Listening States changed shape when sessions took the place of weeks. */
export const versionOf = (feature: Feature) => (feature === 'listening_states' ? 2 : SCHEMA_VERSION)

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
  /** Rank today; null when not heard yet this year. */
  observed_rank: number | null
}

/** Songs are ranked by plays, never by minutes. */
export interface RankedSong extends Omit<RankedForecast, 'projected_minutes'> { projected_plays: Interval }

export interface ForecastSnapshot { as_of: string; projected_minutes: Interval; leader: string; leader_probability: number }

export interface ForecastResult {
  year: number
  as_of: string
  observed_minutes: number
  projected_minutes: Interval
  trajectory: TrajectoryPoint[]
  /** Probability of finishing the year first. May add up to less than 1: the rest is everyone else. */
  number_one: Array<{ artist_id: string; name: string; image_url: string | null; probability: number }>
  rankings: { artists: RankedForecast[]; songs: RankedSong[]; albums: RankedForecast[] }
  snapshots: ForecastSnapshot[]
}

// ─── 4. Listening States ─────────────────────────────────────────────────────
// Lists of four follow the order of `archetypes`. `shares` are averages of session weights: every
// session counts once, however long it was. They are neither listening time nor numbers of sessions.

/** The frozen yardstick every session is measured with. `provisional` until `learned_until` has passed. */
export interface Definition {
  version: number
  provisional: boolean
  learned_from: string
  learned_until: string
  sessions: number
  features: string[]
  middle: number[]
  spread: number[]
  archetypes: number[][]
  /** Distance from the nearest mixture beyond which a session does not fit. */
  limit: number
}
export interface Archetype {
  archetype_id: 'selection' | 'rotation' | 'discovery' | 'immersion'
  label: string
  description: string
  /** Distance from the average session, in standard deviations. */
  profile: Array<{ feature: string; z: number }>
}
/** `share` of the archetype's listening time, the `usual` share in the period, and how many `times` larger, held close to 1 when there is little listening. */
export interface AssociatedArtist { name: string; image_url: string | null; share: number; usual: number; times: number; sessions: number }
export interface AssociatedAlbum extends AssociatedArtist { artist_name: string }
export interface ShareRange { share: number; low: number; high: number }
/** A calendar year, or everything ('all'). */
export interface Period {
  id: string
  start: string
  end: string
  /** The archive does not cover the whole year. */
  partial: boolean
  sessions: number
  minutes: number
  /** Share of sessions in which no archetype has more than half. */
  mixed: number
  shares: ShareRange[]
  /** Share of plays that continue an album, counted directly. */
  album_plays: number
  /** Sessions in which at least half of the plays do. */
  album_sessions: number
  repeated_plays: number
  music: Array<{ artists: AssociatedArtist[]; albums: AssociatedAlbum[] }>
}
export type GenreShares = Partial<Record<GenreId, number>>
/** Shares of classified listening time. */
export interface PeriodGenres { id: string; classified: number; usual: GenreShares; archetypes: GenreShares[] }
/** The features in plain units, in the order of `features`: for the average session, and for those in which one archetype has more than half (null when there are none). */
export interface Typical { average: number[]; archetypes: Array<{ sessions: number; values: number[] | null }> }

export interface ArchetypesResult {
  definition: Definition
  archetypes: Archetype[]
  typical: Typical
  /** Share of all listening time that is in the described sessions. */
  covered: number
  periods: Period[]
  months: Array<{ month: string; sessions: number; shares: number[] }>
  quarters: Array<{ quarter: string; sessions: number; shares: number[]; unfit: number; limit: number; alarm: boolean }>
  changes: Array<{ before: string; after: string; shares: ShareRange[] }>
  /** Added by data/jobs/observatory.ts: see behaviour.ts. */
  genres: PeriodGenres[]
}

// ─── Envelope ────────────────────────────────────────────────────────────────

export interface ResultByFeature {
  obsession_analysis: ObsessionResult
  musical_universe: UniverseResult
  wrapped_forecast: ForecastResult
  listening_states: ArchetypesResult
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
  const ok = e.schema_version === versionOf(feature) && e.feature === feature
    && e.simulated === false && e.validation?.passed === true
  return ok ? e : null
}
