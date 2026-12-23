import { fetchAll } from '@/data/database/fetch-all'
import { attributeListens, buildCatalogue, parseAttributionConfig, type AttributionConfig, type Catalogue, type CreditRow, type RecordingCredit } from './attribution'
import { TRACKING_START } from './periods'
import { buildIdentity, identifyListens, type Identity, type IdentityListen } from './identity'
import { getAnalyticsConfig, getAnalyticsConfigNumber } from '@/data/database/settings'
import { DURATION_COLUMNS, estimateListenDurations, MIN_LISTEN_KEY, MIN_LISTEN_MS, skipsIn, type DurationEstimate, type DurationListen } from './listening-time'

/** Select list for listens: adds Spotify's track and release artists from the raw payload. */
const INFO = 'raw_data->track_metadata->additional_info'
export const SPOTIFY_CREDIT_COLUMNS = `sp_names:${INFO}->artist_names, sp_ids:${INFO}->spotify_artist_ids, sp_release:${INFO}->release_artist_names`

export const ATTRIBUTION_CONFIG_KEY = 'attribution.weights'

export interface Attribution {
  config: AttributionConfig
  catalogue: Catalogue
  identity: Identity
  /** The whole archive (without Spotify history rows and skips), attributed and identified. */
  listens: Array<IdentityListen & { song_key: string }>
  credits: CreditRow[]
  /** Every play since tracking began, measured once, so each page shows the same time for it. Any source. */
  durations: DurationEstimate
  /** Plays that ran under the minimum, and doubles: not listens. Any source. */
  skipped: Set<string>
}

/**
 * The catalogue is built from the whole archive, not the period, so a track is
 * attributed the same way on the weekly, monthly and yearly pages. Spotify
 * history rows are left out: they carry no track-level credits to learn from.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadAttribution(db: any): Promise<Attribution> {
  const [raw, listens, credits, { durations, skipped }] = await Promise.all([
    getAnalyticsConfig(ATTRIBUTION_CONFIG_KEY, db),
    fetchAll<IdentityListen>(() => db.from('listens')
      .select(`id, listened_at, track_name, artist_name, artist_mbid, recording_mbid, album_name, release_group_mbid, ${SPOTIFY_CREDIT_COLUMNS}`)
      .neq('source', 'spotify_history')
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
    fetchAll<RecordingCredit>(() => db.from('artist_credits')
      .select('entity_mbid, artist_mbid, credited_name, join_phrase, position')
      .eq('entity_type', 'recording').order('entity_mbid').order('position').order('id')),
    loadDurations(db),
  ])
  const config = parseAttributionConfig(raw)
  // Skips still say who is credited on a track and which recording a song is.
  const catalogue = buildCatalogue(listens, credits)
  const artists = attributeListens(listens, catalogue, config)
  const identity = buildIdentity(listens, artists)
  const counted = artists.filter(c => !skipped.has(c.listen_id))
  return {
    config, catalogue, identity, durations, skipped, credits: counted,
    listens: identifyListens(listens.filter(l => !skipped.has(l.id)), counted, identity),
  }
}

/**
 * Every play since tracking began, measured (see listening-time.ts), and the ids
 * of those that do not count. Older plays come from Spotify's history: already
 * measured, all over the minimum, and too many to read on every visit.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadDurations(db: any): Promise<Pick<Attribution, 'durations' | 'skipped'>> {
  const [minMs, plays, tracks] = await Promise.all([
    getAnalyticsConfigNumber(MIN_LISTEN_KEY, MIN_LISTEN_MS, db),
    fetchAll<DurationListen>(() => db.from('listens').select(DURATION_COLUMNS)
      .gte('listened_at', TRACKING_START.toISOString())
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
    fetchAll<{ recording_mbid: string; duration_ms: number | null }>(() => db.from('tracks')
      .select('recording_mbid, duration_ms').order('recording_mbid')),
  ])
  const durations = estimateListenDurations(plays, Object.fromEntries(tracks.map(t => [t.recording_mbid, t.duration_ms])), null)
  return { durations, skipped: skipsIn(durations, minMs) }
}
