/**
 * Everything the annual page shows, from one load of the year's plays.
 *
 * The figures come from the same engine as the weekly and monthly pages; only the
 * race, the moments and the number one's details are added here.
 *
 * An open edition ends with the last finished month: a new month joins it on the
 * 1st, all at once, and the days in between change nothing. Nothing is stored, so
 * late plays and corrected metadata still reach the months it covers.
 */
import { heardInHistory } from '@/data/spotify/first-heard'
import { normalizeImageUrl } from '@/data/artwork/hosts'
import { fetchIn } from '@/data/database/fetch-all'
import { addDays, localDate } from '../calendar'
import { albumMeta, artistsHeardBefore, loadPeriodPlays, statsFor, type PeriodPlays } from '../engine'
import { getCurrentMonth, getCurrentYear, TRACKING_START } from '../periods'
import { aggregateArtists, rankArtists, toMinutes, type RankMetric } from '../rankings'
import type { CalendarBucket, StatsResponse } from '../types'
import { editionAt, monthStatus, MONTHS_FOR_RACE, type Edition, type MonthStatus } from './edition'
import { findMilestones, newArtistCandidates, type Milestone } from './milestones'
import { buildRace, type Race } from './race'

export interface AnnualMonth extends CalendarBucket {
  status: MonthStatus
  /** Tracked for only part of its days. */
  partial: boolean
}

export interface LeadDetails {
  /** Local calendar days with a play. */
  days: number
  /** Different songs heard, as a main artist or a guest. */
  tracks: number
  /** Twelve figures, January first; null where the month has none to show. */
  byMonth: Record<RankMetric, Array<number | null>>
}

export interface AnnualEdition {
  edition: Edition
  stats: StatsResponse
  /** Last local date the figures cover. */
  through: string
  lastSync: string | null
  daysWithMusic: number
  months: AnnualMonth[]
  lead: Record<RankMetric, LeadDetails | null>
  race: Race | null
  /** The last two finished, fully tracked months, when they are neighbours. */
  comparison: { previous: MonthPace; latest: MonthPace } | null
  milestones: Array<Omit<Milestone, 'image'> & { imageUrl: string | null; imageKind: 'artist' | 'album' }>
}

export interface MonthPace { start: string; minutesPerDay: number; playsPerDay: number }

export const ANNUAL_TOP_N = 25

/** When ListenBrainz was last read. An imported Spotify file says nothing about newer plays. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function lastSyncAt(db: any): Promise<string | null> {
  const { data, error } = await db.from('sync_log').select('completed_at')
    .eq('status', 'completed').neq('sync_type', 'spotify_import').gte('completed_at', TRACKING_START.toISOString())
    .order('completed_at', { ascending: false }).limit(1)
  if (error) throw new Error(error.message)
  return data?.[0]?.completed_at ?? null
}

function leadDetails(plays: PeriodPlays, metric: RankMetric, months: AnnualMonth[], timezone: string): LeadDetails | null {
  const top = rankArtists(aggregateArtists(plays.credits, plays.msByListen), metric, 1)[0]
  if (!top) return null
  const mine = new Map(plays.credits.filter(c => c.artist_key === top.key && c.role !== 'contributor').map(c => [c.listen_id, c]))
  const days = new Set<string>(), tracks = new Set<string>()
  const byMonth = months.map(() => ({ plays: 0, ms: 0 }))
  for (const l of plays.listens) {
    const c = mine.get(l.id)
    if (!c) continue
    const d = localDate(l.listened_at, timezone)
    days.add(d)
    tracks.add(l.song_key)
    const m = byMonth[Number(d.slice(5, 7)) - 1]
    m.plays++
    m.ms += (plays.msByListen.get(l.id) ?? 0) * c.credit
  }
  const known = (i: number) => months[i].status === 'complete'
  return {
    days: days.size,
    tracks: tracks.size,
    byMonth: { plays: byMonth.map((m, i) => (known(i) ? m.plays : null)), minutes: byMonth.map((m, i) => (known(i) ? toMinutes(m.ms) : null)) },
  }
}

function pace(m: AnnualMonth): MonthPace {
  const days = Number(m.end.slice(8, 10))
  return { start: m.start, minutesPerDay: Math.round(m.minutes / days), playsPerDay: Math.round(m.plays / days * 10) / 10 }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadAnnualEdition(db: any, year: number, timezone: string, now = new Date()): Promise<AnnualEdition> {
  const edition = editionAt(year, now, timezone)
  const period = getCurrentYear(timezone, new Date(Date.UTC(year, 6, 1)))
  period.isPartial = edition.stage !== 'complete'
  // The month in progress waits until it is over
  if (period.isPartial) period.end = new Date(getCurrentMonth(timezone, now).start.getTime() - 1)

  const [loaded, lastSync] = await Promise.all([loadPeriodPlays(db, period), lastSyncAt(db)])
  const stats = await statsFor(db, period, loaded, { timezone, topN: ANNUAL_TOP_N, includeComparison: false, now })
  const { plays } = loaded

  const lastDay = period.isPartial ? addDays(`${edition.today.slice(0, 7)}-01`, -1) : `${year}-12-31`
  const syncedThrough = lastSync ? localDate(lastSync, timezone) : edition.today
  const lastPlay = plays ? localDate(plays.listens[plays.listens.length - 1].listened_at, timezone) : `${year}-01-01`
  const covered = syncedThrough > lastPlay ? syncedThrough : lastPlay
  const through = covered < lastDay ? covered : lastDay

  const coverage = { today: edition.today, trackingStart: localDate(TRACKING_START, timezone), syncedThrough }
  const months: AnnualMonth[] = stats.calendar!.buckets.map(b => ({ ...b, ...monthStatus(b, coverage) }))

  const finished = months.filter(m => m.status === 'complete')
  const [previous, latest] = finished.slice(-2)
  const comparable = edition.monthsComplete >= MONTHS_FOR_RACE && previous && latest && !previous.partial && !latest.partial && previous.plays > 0 && latest.plays > 0

  return {
    edition, stats, through, lastSync, months,
    daysWithMusic: stats.temporal.byDate.length,
    lead: {
      plays: plays && leadDetails(plays, 'plays', months, timezone),
      minutes: plays && leadDetails(plays, 'minutes', months, timezone),
    },
    race: plays && edition.monthsComplete >= MONTHS_FOR_RACE
      ? buildRace(plays.listens, plays.credits, plays.msByListen, timezone, `${year}-01-01`, through) : null,
    comparison: comparable ? { previous: pace(previous), latest: pace(latest) } : null,
    milestones: plays ? await loadMilestones(db, plays, stats, period.start, timezone) : [],
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function loadMilestones(db: any, plays: PeriodPlays, stats: StatsResponse, start: Date, timezone: string): Promise<AnnualEdition['milestones']> {
  const candidates = newArtistCandidates(plays.listens, plays.credits, artistsHeardBefore(plays.attribution, start), timezone, localDate(TRACKING_START, timezone))
  const history = await heardInHistory(db, start, candidates.map(c => c.name), [])
  const newArtist = candidates.find(c => !history.artist(c.name)) ?? null
  const found = findMilestones({ listens: plays.listens, credits: plays.credits, records: stats.records, newArtist, timezone })

  const groups = found.flatMap(m => ('releaseGroup' in m.image && m.image.releaseGroup) || [])
  const artists = found.flatMap(m => ('artistMbid' in m.image && m.image.artistMbid) || [])
  const [albums, photos] = await Promise.all([
    albumMeta(db, groups),
    fetchIn<{ artist_mbid: string; photo_url: string | null }>(artists,
      chunk => db.from('artists').select('artist_mbid, photo_url').eq('image_broken', false).in('artist_mbid', chunk).order('artist_mbid')),
  ])
  const photo = new Map(photos.map(p => [p.artist_mbid, p.photo_url]))
  return found.map(({ image, ...m }) => 'artistMbid' in image
    ? { ...m, imageKind: 'artist', imageUrl: normalizeImageUrl(photo.get(image.artistMbid ?? '')) }
    : { ...m, imageKind: 'album', imageUrl: normalizeImageUrl(albums.get(image.releaseGroup ?? '')?.artwork_url) })
}
