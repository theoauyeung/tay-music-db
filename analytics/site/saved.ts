/**
 * Saved statistics for finished weeks, months and years.
 *
 * Working out a period reads the whole archive, because songs and credits are
 * recognised across all of it. A finished period rarely changes, so its result
 * is kept and reused for as long as its fingerprint stays the same. The
 * fingerprint covers what the figures are made of: the plays of the period and
 * of the one it is compared with, their track lengths, credits, albums and
 * pictures, how many plays came before, and the settings. A late play, a
 * corrected album or a history import changes it, and the period is worked out
 * again on the next visit.
 *
 * What it cannot see is something learned from plays *after* the period (say, a
 * guest's name matched for the first time next month). KEEP_S limits how long
 * that can take to show. Every build starts afresh, so a change to the engine
 * never shows old figures.
 */
import { createHash } from 'crypto'
import { unstable_cache } from 'next/cache'
import { fetchAll, fetchIn } from '@/data/database/fetch-all'
import { createServerClient } from '@/data/database/server'
import { ATTRIBUTION_CONFIG_KEY } from './attribution-data'
import { localDate } from './calendar'
import { calendarLink, getStats, TOP_N_KEY } from './engine'
import { MIN_LISTEN_KEY } from './listening-time'
import type { Period } from './periods'
import type { StatsResponse } from './types'

const KEEP_S = 30 * 24 * 60 * 60
const NEIGHBOURS_MS = 60 * 60 * 1000
const SETTINGS = [ATTRIBUTION_CONFIG_KEY, MIN_LISTEN_KEY, TOP_N_KEY]

export const isFinished = (period: Period, now = new Date()) => period.type !== 'range' && period.end < now

interface Play { measured_ts: string | null; measured_ms: number | null; listened_at: string; listenbrainz_id: string | null; recording_mbid: string | null; release_group_mbid: string | null; duration_ms: number | null }

/** Changes whenever the statistics of a finished period could. Reads only rows of the period and the one before it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fingerprint(db: any, period: Period): Promise<string> {
  // The comparison looks back by the length of the period (see computeComparison)
  const from = new Date(2 * period.start.getTime() - period.end.getTime()).toISOString()
  // A play is measured against its neighbours, so the first ones after the period belong too
  const to = new Date(period.end.getTime() + NEIGHBOURS_MS).toISOString()
  const [plays, earlier, settings] = await Promise.all([
    fetchAll<Play>(() => db.from('listens')
      .select('listened_at, listenbrainz_id, recording_mbid, release_group_mbid, duration_ms, measured_ts:raw_data->spotify_history->>ts, measured_ms:raw_data->spotify_history->ms')
      .gte('listened_at', from).lt('listened_at', to)
      .order('listened_at', { ascending: true }).order('id', { ascending: true })),
    db.from('listens').select('id', { count: 'exact', head: true }).lt('listened_at', from),
    db.from('analytics_config').select('key, value').in('key', SETTINGS).order('key'),
  ])
  const failed = earlier.error ?? settings.error
  if (failed) throw new Error(failed.message)

  const recordings = plays.map(p => p.recording_mbid).filter(Boolean) as string[]
  const [tracks, credits, albums] = await Promise.all([
    fetchIn(recordings, ids => db.from('tracks').select('recording_mbid, duration_ms').in('recording_mbid', ids).order('recording_mbid')),
    fetchIn<{ artist_mbid: string | null }>(recordings, ids => db.from('artist_credits').select('entity_mbid, artist_mbid, credited_name, join_phrase, position')
      .eq('entity_type', 'recording').in('entity_mbid', ids).order('entity_mbid').order('position').order('id')),
    fetchIn(plays.map(p => p.release_group_mbid).filter(Boolean) as string[], ids => db.from('albums')
      .select('release_group_mbid, artwork_url, mb_title, spotify_release_name, display_name_override').in('release_group_mbid', ids).order('release_group_mbid')),
  ])
  const artists = await fetchIn(credits.map(c => c.artist_mbid).filter(Boolean) as string[],
    ids => db.from('artists').select('artist_mbid, photo_url').eq('image_broken', false).in('artist_mbid', ids).order('artist_mbid'))

  return createHash('sha256').update(JSON.stringify([plays, earlier.count, settings.data, tracks, credits, albums, artists])).digest('hex')
}

/** Links from a month to its weeks count back from today, so a saved result needs them set again. */
export function relink(stats: StatsResponse, today: string): StatsResponse {
  const calendar = stats.calendar
  if (!calendar) return stats
  return { ...stats, calendar: { ...calendar, buckets: calendar.buckets.map(b => ({ ...b, link: calendarLink(calendar.unit, b, today) })) } }
}

/** getStats with a comparison, saved once the period is over. */
export async function getPeriodStats(period: Period, timezone: string): Promise<StatsResponse> {
  if (!isFinished(period)) return getStats(period, { timezone, includeComparison: true })
  const key = [period.type, period.start.toISOString(), period.end.toISOString(), timezone]
  const print = await fingerprint(createServerClient(), period)
  const saved = unstable_cache(() => {
    console.log(`Working out ${key.join(' ')}`)
    return getStats(period, { timezone, includeComparison: true })
  }, ['finished-stats', process.env.BUILD_STAMP ?? '', ...key, print], { revalidate: KEEP_S })
  return relink(await saved(), localDate(new Date(), timezone))
}
