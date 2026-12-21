import { attributeListens, type CreditRow } from '@/analytics/site/attribution'
import { loadAttribution, SPOTIFY_CREDIT_COLUMNS } from '@/analytics/site/attribution-data'
import { localDate, mondayOf } from '@/analytics/site/calendar'
import { identifyListens, type IdentityListen } from '@/analytics/site/identity'
import { fetchAll } from '@/data/database/fetch-all'
import rules from '@/analytics/models/observatory/readiness.json'
import type { Feature } from './schemas'

export type Metric = keyof typeof rules.metrics
export type Measures = Record<Metric, number>

/** A silence this long between two plays starts a new listening session. */
const SESSION_GAP_MS = 30 * 60_000

export interface Requirement { metric: Metric; label: string; have: number; need: number }

/** Progress towards a first attempt at the model. Meeting every minimum does not publish anything. */
export function requirements(feature: Feature, have: Measures): Requirement[] {
  const minimums = rules.features[feature].minimums as Partial<Record<Metric, number>>
  return (Object.entries(minimums) as Array<[Metric, number]>)
    .map(([metric, need]) => ({ metric, label: rules.metrics[metric], have: have[metric], need }))
}

export const validationRule = (feature: Feature): string => rules.features[feature].validation

export function measure(
  listens: Array<{ id: string; listened_at: string; song_key: string }>,
  credits: CreditRow[], timezone: string, now: Date,
): Measures {
  const times = listens.map(l => Date.parse(l.listened_at)).sort((a, b) => a - b)
  if (!times.length) return { plays: 0, listening_days: 0, full_weeks: 0, full_months: 0, sessions: 0, repeat_songs: 0, regular_artists: 0 }

  const days = new Set(times.map(t => localDate(new Date(t), timezone)))
  const today = localDate(now, timezone)
  const past = [...days].sort()
  const first = past[0]
  // A week or month counts once it is over, if it was tracked from its first day
  // and has any listening in it. Gaps in the history therefore do not count.
  const weeks = new Set(past.map(mondayOf))
  const months = new Set(past.map(d => d.slice(0, 7)))
  const fullWeeks = [...weeks].filter(w => w >= first && w < mondayOf(today)).length
  const fullMonths = [...months].filter(m => `${m}-01` >= first && m < today.slice(0, 7)).length

  const count = (keys: string[], min: number) => {
    const n = new Map<string, number>()
    for (const k of keys) n.set(k, (n.get(k) ?? 0) + 1)
    return [...n.values()].filter(v => v >= min).length
  }
  return {
    plays: listens.length,
    listening_days: days.size,
    full_weeks: fullWeeks,
    full_months: fullMonths,
    sessions: 1 + times.filter((t, i) => i > 0 && t - times[i - 1] > SESSION_GAP_MS).length,
    repeat_songs: count(listens.map(l => l.song_key), 10),
    regular_artists: count(credits.filter(c => c.role === 'primary').map(c => c.artist_key), 5),
  }
}

/** Measured on every play in the archive, imported Spotify history included. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadMeasures(db: any, timezone: string, now = new Date()): Promise<Measures> {
  const [attribution, loaded] = await Promise.all([
    loadAttribution(db),
    fetchAll<IdentityListen & { listened_at: string }>(() => db.from('listens')
      .select(`id, listened_at, track_name, artist_name, artist_mbid, recording_mbid, album_name, release_group_mbid, source, ${SPOTIFY_CREDIT_COLUMNS}`)
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
  ])
  const counted = loaded.filter(l => !attribution.skipped.has(l.id))
  const credits = attributeListens(counted, attribution.catalogue, attribution.config)
  return measure(identifyListens(counted, credits, attribution.identity), credits, timezone, now)
}
