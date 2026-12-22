import { toZonedTime } from 'date-fns-tz'
import { normalizeImageUrl } from '@/data/artwork/hosts'
import { estimateListenDurations, withoutPlays, type DurationEstimate } from './listening-time'
import { aggregateArtists, countArtistRoles, rankArtists, rankEntities, toMinutes, type CreditRow } from './rankings'
import { attributeListens, type AttributionListen } from './attribution'
import { heardInHistory } from '@/data/spotify/first-heard'
import { identifyListens, type IdentityListen } from './identity'
import { loadAttribution, SPOTIFY_CREDIT_COLUMNS, type Attribution } from './attribution-data'
import { fetchAll, fetchIn } from '@/data/database/fetch-all'
import { bucketSpecs, buildCalendar, daysBetween, localDate, mondayOf, type BucketState, type CalendarUnit } from './calendar'
import { displayAlbumName } from './display'
import { createServerClient } from '@/data/database/server'
import { getTimezone, getAnalyticsConfigNumber } from '@/data/database/settings'
import type { StatsResponse, StatsOptions, ListeningCalendar, TopArtist, TopTrack, TopAlbum, TemporalStats, DiscoveryStats, DiversityStats, PersonalRecords, PeriodComparison } from './types'
import { TRACKING_START, type Period } from './periods'

const LISTEN_COLUMNS = 'id, listened_at, track_name, artist_name, album_name, recording_mbid, artist_mbid, release_group_mbid, source, duration_ms, ' + SPOTIFY_CREDIT_COLUMNS

export const TOP_N_KEY = 'monthly_issue.top_n'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Listen = any

/** Every listen in [start, end), paginated past PostgREST's 1,000-row cap. */
async function loadListens(db: DB, start: string, end: string): Promise<Listen[]> {
  return fetchAll<Listen>(() => db.from('listens').select(LISTEN_COLUMNS)
    .gte('listened_at', start).lt('listened_at', end)
    .order('listened_at', { ascending: true }).order('id', { ascending: true }))
}

/** Estimated per-listen durations, capped against the listen preceding the period. */
async function loadDurations(db: DB, listens: Listen[], start: string): Promise<DurationEstimate> {
  const recMbids = listens.filter(l => !l.duration_ms && l.recording_mbid).map(l => l.recording_mbid)
  const trackRows = await fetchIn<{ recording_mbid: string; duration_ms: number | null }>(recMbids,
    chunk => db.from('tracks').select('recording_mbid, duration_ms').in('recording_mbid', chunk).order('recording_mbid'))
  const trackDurations: Record<string, number | null> = {}
  for (const t of trackRows) trackDurations[t.recording_mbid] = t.duration_ms

  const { data: before, error } = await db.from('listens').select('listened_at')
    .lt('listened_at', start).order('listened_at', { ascending: false }).limit(1)
  if (error) throw new Error(error.message)
  return estimateListenDurations(listens, trackDurations, before?.[0]?.listened_at ?? null)
}

/** A period's plays, measured, attributed and identified, with skips left out. */
export interface PeriodPlays {
  listens: Listen[]
  credits: CreditRow[]
  durations: DurationEstimate
  msByListen: Map<string, number>
  attribution: Attribution
}

/** `plays` is null when nothing in the period counts as a listen. */
export async function loadPeriodPlays(db: DB, period: Period): Promise<{ plays: PeriodPlays | null; skipped: number }> {
  const start = period.start.toISOString()
  const everyPlay = await loadListens(db, start, period.end.toISOString())
  if (everyPlay.length === 0) return { plays: null, skipped: 0 }

  // Durations are estimated over every play, skips included (a skip still marks
  // when the next play began), then skips are left out of everything.
  const [allDurations, attribution] = await Promise.all([loadDurations(db, everyPlay, start), loadAttribution(db)])
  const loaded = everyPlay.filter(l => !attribution.skipped.has(l.id))
  if (loaded.length === 0) return { plays: null, skipped: everyPlay.length }
  const durations = withoutPlays(allDurations, attribution.skipped)
  const credits = attributeListens(loaded as AttributionListen[], attribution.catalogue, attribution.config)
  const listens: Listen[] = identifyListens(loaded as IdentityListen[], credits, attribution.identity)
  const msByListen = new Map([...durations.byId].map(([id, d]) => [id, d.ms]))
  return { plays: { listens, credits, durations, msByListen, attribution }, skipped: everyPlay.length - loaded.length }
}

export async function getStats(period: Period, options: StatsOptions = {}): Promise<StatsResponse> {
  const db = createServerClient()
  const timezone = options.timezone ?? await getTimezone()
  const topN = options.topN ?? await getAnalyticsConfigNumber(TOP_N_KEY, 10)
  return statsFor(db, period, await loadPeriodPlays(db, period), { ...options, timezone, topN })
}

/** The statistics of plays already loaded with loadPeriodPlays. */
export async function statsFor(
  db: DB, period: Period, { plays, skipped }: { plays: PeriodPlays | null; skipped: number },
  options: StatsOptions & { timezone: string; topN: number },
): Promise<StatsResponse> {
  const { timezone, topN, now = new Date() } = options
  if (!plays) {
    const r = buildEmptyResponse(period, timezone)
    return { ...r, overview: { ...r.overview, skippedListens: skipped }, calendar: await computeCalendar(db, period, [], [], new Map(), timezone, now) }
  }
  const { listens, credits, durations, msByListen, attribution } = plays

  const [topArtistsByMinutes, topArtistsByPlays] = await computeTopArtists(db, credits, msByListen, durations.totalMs, topN)
  const [topTracksByPlays, topTracksByMinutes] = await computeTopTracks(db, listens, msByListen, topN)
  const [topAlbumsByMinutes, topAlbumsByPlays] = await computeTopAlbums(db, listens, msByListen, topN)

  const [overview, temporal, discovery, diversity, records] =
    await Promise.all([
      computeOverview(listens, credits, durations, period, timezone, skipped, now),
      computeTemporal(listens, period, timezone),
      computeDiscovery(db, listens, credits, attribution, period),
      computeDiversity(credits),
      computeRecords(listens, period, timezone),
    ])

  const calendar = await computeCalendar(db, period, listens, credits, msByListen, timezone, now)

  let comparison: PeriodComparison | null = null
  if (options.includeComparison !== false) {
    comparison = await computeComparison(db, period, overview.totalListens, overview.estimatedMinutes, topArtistsByPlays, attribution)
  }

  // Rankings default to plays for every category; the minutes ordering is under `rankings`.
  const topArtists = topArtistsByPlays, topTracks = topTracksByPlays, topAlbums = topAlbumsByPlays

  return {
    period: {
      start: period.start.toISOString(),
      end: period.end.toISOString(),
      type: period.type,
      isPartial: period.isPartial,
      trackingStartDate: period.trackingStartDate?.toISOString() ?? null,
    },
    timezone,
    overview,
    topArtists,
    topTracks,
    topAlbums,
    rankings: {
      artists: { minutes: topArtistsByMinutes, plays: topArtistsByPlays },
      tracks: { plays: topTracksByPlays, minutes: topTracksByMinutes },
      albums: { minutes: topAlbumsByMinutes, plays: topAlbumsByPlays },
    },
    temporal,
    discovery,
    diversity,
    records,
    calendar,
    comparison,
  }
}

/** Where a bucket leads: its own weekly or monthly page, counted back from today. */
export function calendarLink(unit: CalendarUnit, b: { state: BucketState; start: string }, today: string) {
  if (b.state !== 'active') return null
  if (unit === 'week') return { period: 'weekly' as const, offset: -Math.round(daysBetween(mondayOf(b.start), mondayOf(today)) / 7) }
  if (unit === 'month') {
    const months = (Number(today.slice(0, 4)) - Number(b.start.slice(0, 4))) * 12 + (Number(today.slice(5, 7)) - Number(b.start.slice(5, 7)))
    return { period: 'monthly' as const, offset: -months }
  }
  return null
}

// The Listening Calendar: weeks of a month, days of a week, months of a year.
// Uses the same per-listen minute estimates as the overview, so the buckets add
// up to the headline minutes and plays.
async function computeCalendar(db: DB, period: Period, listens: Listen[], credits: CreditRow[], msByListen: Map<string, number>, timezone: string, now: Date): Promise<ListeningCalendar | null> {
  if (period.type === 'range') return null
  const firstDay = localDate(period.start, timezone)
  const lastDay = localDate(new Date(period.end.getTime() - 1), timezone)
  const today = localDate(now, timezone)
  // Calendar date the archive began; periods only carry it when it falls inside them
  const trackingStart = (period.trackingStartDate ?? TRACKING_START).toISOString().slice(0, 10)
  const { unit, specs } = bucketSpecs(period.type, firstDay, lastDay)
  const buckets = buildCalendar(specs, listens, credits, msByListen, timezone, today, trackingStart)

  const artistMbids = buckets.map(b => b.topArtist?.mbid).filter(Boolean) as string[]
  const rgMbids = buckets.flatMap(b => [b.topTrack?.rgMbid, b.topAlbum?.rgMbid]).filter(Boolean) as string[]
  const [artistRows, meta] = await Promise.all([
    fetchIn<{ artist_mbid: string; photo_url: string | null }>([...new Set(artistMbids)],
      chunk => db.from('artists').select('artist_mbid, photo_url').in('artist_mbid', chunk).order('artist_mbid')),
    albumMeta(db, [...new Set(rgMbids)]),
  ])
  const photo = new Map(artistRows.map(a => [a.artist_mbid, normalizeImageUrl(a.photo_url)]))

  return {
    unit,
    buckets: buckets.map(b => ({
      key: b.key,
      start: b.start,
      end: b.end,
      state: b.state,
      isCurrent: b.isCurrent,
      plays: b.plays,
      minutes: b.minutes,
      uniqueArtists: b.uniqueArtists,
      uniqueTracks: b.uniqueTracks,
      uniqueAlbums: b.uniqueAlbums,
      topArtist: b.topArtist && {
        name: b.topArtist.name,
        photoUrl: b.topArtist.mbid ? (photo.get(b.topArtist.mbid) ?? null) : null,
        listens: b.topArtist.listens,
        minutes: Math.round(b.topArtist.ms / 60_000),
      },
      topTrack: b.topTrack && {
        trackName: b.topTrack.name,
        artistName: b.topTrack.artistName,
        artworkUrl: b.topTrack.rgMbid ? normalizeImageUrl(meta.get(b.topTrack.rgMbid)?.artwork_url) : null,
        listens: b.topTrack.listens,
        minutes: Math.round(b.topTrack.ms / 60_000),
      },
      topAlbum: b.topAlbum && (() => {
        const m = b.topAlbum!.rgMbid ? meta.get(b.topAlbum!.rgMbid) : undefined
        return {
          albumName: m ? displayAlbumName({ ...m, fallback: b.topAlbum!.name }) : b.topAlbum!.name,
          artistName: b.topAlbum!.artistName,
          artworkUrl: normalizeImageUrl(m?.artwork_url),
          listens: b.topAlbum!.listens,
          minutes: Math.round(b.topAlbum!.ms / 60_000),
        }
      })(),
      link: calendarLink(unit, b, today),
    })),
  }
}

function computeOverview(listens: Listen[], credits: CreditRow[], durations: DurationEstimate, period: Period, timezone: string, skippedListens: number, now: Date) {
  const totalListens = listens.length

  const estimatedMinutes = toMinutes(durations.totalMs)
  const estimatedHours = Math.round(durations.totalMs / 3_600_000 * 10) / 10

  const uniqueTracks = new Set(listens.map(l => l.song_key)).size
  const uniqueAlbums = new Set(listens.map(l => l.release_group_mbid ?? l.album_name).filter(Boolean)).size
  const artistRoles = countArtistRoles(credits)

  // Use elapsed tracked days (not future days) for average
  const trackingStart = period.trackingStartDate ?? period.start
  const effectiveEnd = period.end < now ? period.end : now
  const elapsedMs = effectiveEnd.getTime() - trackingStart.getTime()
  const elapsedDays = Math.max(1, elapsedMs / 86400000)

  const avgDailyListens = Math.round((totalListens / elapsedDays) * 10) / 10
  const avgDailyMinutes = estimatedMinutes ? Math.round(estimatedMinutes / elapsedDays * 10) / 10 : null

  const byDate: Record<string, number> = {}
  for (const l of listens) {
    const date = localDate(l.listened_at, timezone)
    byDate[date] = (byDate[date] ?? 0) + 1
  }
  const mostActiveDay = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0]

  const byHour: Record<number, number> = {}
  for (const l of listens) {
    const zoned = toZonedTime(new Date(l.listened_at), timezone)
    const h = zoned.getHours()
    byHour[h] = (byHour[h] ?? 0) + 1
  }
  const mostActiveHour = Object.entries(byHour).sort((a, b) => b[1] - a[1])[0]

  return {
    totalListens,
    estimatedMinutes,
    estimatedHours,
    durationCoverage: Math.round(durations.coverage * 100) / 100,
    imputedMinutesShare: durations.totalMs ? Math.round(durations.imputedMs / durations.totalMs * 100) / 100 : 0,
    uncertainMinutes: Math.round(durations.unmeasuredMs / 60_000),
    cappedListens: durations.cappedListens,
    skippedListens,
    uniqueTracks,
    uniqueArtists: artistRoles.primary,
    collaboratorArtists: artistRoles.featuredOnly,
    creditedOnlyArtists: artistRoles.contributorOnly,
    uniqueAlbums,
    avgDailyListens,
    avgDailyMinutes,
    mostActiveDay: { date: mostActiveDay?.[0] ?? '', listens: mostActiveDay?.[1] ?? 0 },
    mostActiveHour: { hour: parseInt(mostActiveHour?.[0] ?? '0'), listens: mostActiveHour?.[1] ?? 0 },
  }
}

// Artists rank by role-weighted streams or minutes; actual appearances travel
// alongside. See analytics/site/attribution.ts and rankings.ts.
async function computeTopArtists(db: DB, credits: CreditRow[], msByListen: Map<string, number>, totalMs: number, topN: number): Promise<[TopArtist[], TopArtist[]]> {
  const all = aggregateArtists(credits, msByListen)
  const byMinutes = rankArtists(all, 'minutes', topN)
  const byPlays = rankArtists(all, 'plays', topN)

  const mbids = [...byMinutes, ...byPlays].map(a => a.mbid).filter(Boolean) as string[]
  const artistRows = await fetchIn<{ artist_mbid: string; photo_url: string | null }>(mbids,
    chunk => db.from('artists').select('artist_mbid, photo_url').in('artist_mbid', chunk).order('artist_mbid'))
  const photoMap: Record<string, string | null> = {}
  for (const a of artistRows) photoMap[a.artist_mbid] = normalizeImageUrl(a.photo_url)

  const shape = (list: typeof all): TopArtist[] => list.map((a, i) => ({
    artistMbid: a.mbid,
    name: a.name,
    listens: a.listens,
    primaryListens: a.primaryListens,
    featuredListens: a.featuredListens,
    weightedStreams: Math.round(a.score * 100) / 100,
    estimatedMinutes: toMinutes(a.ms),
    appearanceMinutes: toMinutes(a.appearanceMs),
    sharePercent: totalMs ? Math.round((a.shareMs / totalMs) * 1000) / 10 : 0,
    photoUrl: a.mbid ? (photoMap[a.mbid] ?? null) : null,
    rank: i + 1,
    rankChange: null,
  }))
  return [shape(byMinutes), shape(byPlays)]
}

export async function albumMeta(db: DB, rgMbids: string[]) {
  const rows = await fetchIn<{ release_group_mbid: string; artwork_url: string | null; mb_title: string | null; spotify_release_name: string | null; display_name_override: string | null }>(rgMbids,
    chunk => db.from('albums').select('release_group_mbid, artwork_url, mb_title, spotify_release_name, display_name_override')
      .in('release_group_mbid', chunk).order('release_group_mbid'))
  return new Map(rows.map(r => [r.release_group_mbid, r]))
}

// Tracks: ranked by plays by default, minutes as the alternative.
async function computeTopTracks(db: DB, listens: Listen[], msByListen: Map<string, number>, topN: number): Promise<[TopTrack[], TopTrack[]]> {
  const agg = new Map<string, { key: string; name: string; artistName: string; mbid: string | null; rgMbid: string | null; listens: number; ms: number }>()
  for (const l of listens) {
    const key = l.song_key
    const t = agg.get(key) ?? { key, name: l.track_name, artistName: l.artist_name, mbid: l.recording_mbid ?? null, rgMbid: l.release_group_mbid ?? null, listens: 0, ms: 0 }
    t.listens++
    t.ms += msByListen.get(l.id) ?? 0
    t.rgMbid = t.rgMbid ?? l.release_group_mbid ?? null
    t.mbid = t.mbid ?? l.recording_mbid ?? null
    agg.set(key, t)
  }
  const byPlays = rankEntities([...agg.values()], 'plays', topN)
  const byMinutes = rankEntities([...agg.values()], 'minutes', topN)
  const meta = await albumMeta(db, [...byPlays, ...byMinutes].map(t => t.rgMbid).filter(Boolean) as string[])

  const shape = (list: typeof byPlays): TopTrack[] => list.map((t, i) => ({
    recordingMbid: t.mbid,
    trackName: t.name,
    artistName: t.artistName,
    artworkUrl: t.rgMbid ? normalizeImageUrl(meta.get(t.rgMbid)?.artwork_url) : null,
    listens: t.listens,
    estimatedMinutes: toMinutes(t.ms),
    rank: i + 1,
    rankChange: null,
  }))
  return [shape(byPlays), shape(byMinutes)]
}

// Albums: ranked by minutes by default, plays as the alternative.
async function computeTopAlbums(db: DB, listens: Listen[], msByListen: Map<string, number>, topN: number): Promise<[TopAlbum[], TopAlbum[]]> {
  const agg = new Map<string, { key: string; name: string; artistName: string; mbid: string | null; listens: number; ms: number; tracks: Set<string> }>()
  for (const l of listens) {
    if (!l.album_name && !l.release_group_mbid) continue
    const key = l.release_group_mbid ?? l.album_name
    const a = agg.get(key) ?? { key, name: l.album_name ?? '', artistName: l.artist_name, mbid: l.release_group_mbid ?? null, listens: 0, ms: 0, tracks: new Set<string>() }
    a.listens++
    a.ms += msByListen.get(l.id) ?? 0
    a.tracks.add(l.song_key)
    agg.set(key, a)
  }
  const byMinutes = rankEntities([...agg.values()], 'minutes', topN)
  const byPlays = rankEntities([...agg.values()], 'plays', topN)
  const meta = await albumMeta(db, [...byMinutes, ...byPlays].map(a => a.mbid).filter(Boolean) as string[])

  const shape = (list: typeof byMinutes): TopAlbum[] => list.map((a, i) => {
    const m = a.mbid ? meta.get(a.mbid) : undefined
    return {
      releaseGroupMbid: a.mbid,
      albumName: m ? displayAlbumName({ ...m, fallback: a.name }) : a.name,
      artistName: a.artistName,
      artworkUrl: normalizeImageUrl(m?.artwork_url),
      listens: a.listens,
      estimatedMinutes: toMinutes(a.ms),
      uniqueTracks: a.tracks.size,
      rank: i + 1,
      rankChange: null,
    }
  })
  return [shape(byMinutes), shape(byPlays)]
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeTemporal(listens: any[], period: Period, timezone: string): TemporalStats {
  const byHour = new Array(24).fill(0)
  const byDayOfWeek = new Array(7).fill(0)
  const heatmap: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0))
  const byDate: Record<string, number> = {}

  for (const l of listens) {
    const d = new Date(l.listened_at)
    const zoned = toZonedTime(d, timezone)
    const hour = zoned.getHours()
    const dow = (zoned.getDay() + 6) % 7
    const date = localDate(d, timezone)

    byHour[hour]++
    byDayOfWeek[dow]++
    heatmap[dow][hour]++
    byDate[date] = (byDate[date] ?? 0) + 1
  }

  const sortedDates = Object.entries(byDate).sort(([a], [b]) => a.localeCompare(b))
  let running = 0
  const cumulative = sortedDates.map(([date, count]) => {
    running += count
    return { date, listens: running }
  })

  return {
    byHour,
    byDayOfWeek,
    byDate: sortedDates.map(([date, listens]) => ({ date, listens })),
    heatmap,
    cumulative,
  }
}

/** Keys of artists credited on a play before `start` (imported history is separate: see heardInHistory). */
export function artistsHeardBefore(attribution: Attribution, start: Date): Set<string> {
  const ids = new Set(attribution.listens.filter(l => new Date(l.listened_at!) < start).map(l => l.id))
  return new Set(attribution.credits.filter(c => c.role !== 'contributor' && ids.has(c.listen_id)).map(c => c.artist_key))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeDiscovery(db: any, listens: any[], credits: CreditRow[], attribution: Attribution, period: Period): Promise<DiscoveryStats> {
  const albumIds = [...new Set(listens.map(l => l.release_group_mbid).filter(Boolean))]

  const summaries = (type: string, ids: string[]) => fetchIn<{ entity_id: string; first_listened_at: string }>(ids,
    chunk => db.from('entity_listen_summary').select('entity_id, first_listened_at')
      .eq('entity_type', type).in('entity_id', chunk).order('entity_id'))
  const albumSummaries = await summaries('album', albumIds)

  const isInPeriod = (ts: string) => {
    const d = new Date(ts)
    return d >= period.start && d < period.end
  }

  // New artists: heard as a primary artist now, and never credited on an earlier play.
  const earlier = attribution.listens.filter(l => new Date(l.listened_at!) < period.start)
  const heardBefore = artistsHeardBefore(attribution, period.start)
  const songsBefore = new Set(earlier.map(l => l.song_key))
  const lead = new Map<string, string>()
  for (const c of credits) if (c.role === 'primary' && !lead.has(c.listen_id)) lead.set(c.listen_id, c.artist_name)
  const artistsNow = new Map(credits.filter(c => c.role === 'primary' && !heardBefore.has(c.artist_key)).map(c => [c.artist_key, c.artist_name]))
  const songsNow = new Map<string, { artist: string; title: string }>(listens.filter(l => !songsBefore.has(l.song_key))
    .map(l => [l.song_key, { artist: lead.get(l.id) ?? l.artist_name, title: l.track_name }]))
  const history = await heardInHistory(db, period.start, [...artistsNow.values()], [...songsNow.values()])
  const newArtists = [...artistsNow.values()].filter(name => !history.artist(name)).length
  const newTracks = [...songsNow.values()].filter(s => !history.song(s.artist, s.title)).length
  const newAlbums = (albumSummaries ?? []).filter((s: { first_listened_at: string }) => isInPeriod(s.first_listened_at)).length

  return {
    newArtists,
    newTracks,
    newAlbums,
    newVsReturning: { new: newTracks, returning: listens.length - newTracks },
  }
}

// Diversity runs on weighted shares: one play adds up to 1 across its artists.
function computeDiversity(credits: CreditRow[]): DiversityStats {
  const shares: Record<string, number> = {}
  for (const c of credits) if (c.share > 0) shares[c.artist_key] = (shares[c.artist_key] ?? 0) + c.share

  const sorted = Object.values(shares).sort((a, b) => b - a)
  const total = sorted.reduce((s, c) => s + c, 0) || 1
  const top5 = sorted.slice(0, 5).reduce((s, c) => s + c, 0)
  const top10 = sorted.slice(0, 10).reduce((s, c) => s + c, 0)

  let entropy = 0
  for (const c of sorted) {
    const p = c / total
    if (p > 0) entropy -= p * Math.log2(p)
  }

  return {
    top5SharePercent: Math.round((top5 / total) * 1000) / 10,
    top10SharePercent: Math.round((top10 / total) * 1000) / 10,
    shannonEntropy: Math.round(entropy * 1000) / 1000,
    effectiveArtistCount: Math.round(Math.pow(2, entropy)),
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function computeRecords(listens: any[], period: Period, timezone: string): PersonalRecords {
  const byDate: Record<string, number> = {}
  const byTrack: Record<string, { trackName: string; artistName: string; count: number }> = {}

  for (const l of listens) {
    const date = localDate(l.listened_at, timezone)
    byDate[date] = (byDate[date] ?? 0) + 1
    const key = l.song_key
    if (!byTrack[key]) byTrack[key] = { trackName: l.track_name, artistName: l.artist_name, count: 0 }
    byTrack[key].count++
  }

  const mostActiveDay = Object.entries(byDate).sort((a, b) => b[1] - a[1])[0]
  const mostRepeated = Object.values(byTrack).sort((a, b) => b.count - a.count)[0]

  const dates = Object.keys(byDate).sort()
  let maxStreak = 0, currentStreak = 0, streakStart = dates[0], streakEnd = dates[0]
  let tempStart = dates[0]

  for (let i = 0; i < dates.length; i++) {
    if (i === 0) { currentStreak = 1; continue }
    const diff = (new Date(dates[i]).getTime() - new Date(dates[i - 1]).getTime()) / 86400000
    if (diff === 1) {
      currentStreak++
    } else {
      if (currentStreak > maxStreak) { maxStreak = currentStreak; streakStart = tempStart; streakEnd = dates[i - 1] }
      currentStreak = 1
      tempStart = dates[i]
    }
  }
  if (currentStreak > maxStreak) { maxStreak = currentStreak; streakStart = tempStart; streakEnd = dates[dates.length - 1] }

  return {
    mostListensInADay: { date: mostActiveDay?.[0] ?? '', listens: mostActiveDay?.[1] ?? 0 },
    mostRepeatedTrack: mostRepeated ? { trackName: mostRepeated.trackName, artistName: mostRepeated.artistName, listens: mostRepeated.count } : null,
    longestStreak: maxStreak > 0 ? { days: maxStreak, start: streakStart, end: streakEnd } : null,
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function computeComparison(db: any, period: Period, currentListens: number, currentMinutes: number | null, topArtists: TopArtist[], attribution: Attribution): Promise<PeriodComparison | null> {
  const periodMs = period.end.getTime() - period.start.getTime()
  const prevEnd = period.start
  const prevStart = new Date(prevEnd.getTime() - periodMs)

  const prevEvery = await loadListens(db, prevStart.toISOString(), prevEnd.toISOString())
  const prevListens = prevEvery.filter(l => !attribution.skipped.has(l.id))
  if (prevListens.length === 0) return null
  const prevDurations = withoutPlays(await loadDurations(db, prevEvery, prevStart.toISOString()), attribution.skipped)
  const prevMinutes = toMinutes(prevDurations.totalMs)

  const prevTotal = prevListens.length
  const delta = currentListens - prevTotal
  const deltaPercent = prevTotal > 0 ? Math.round((delta / prevTotal) * 1000) / 10 : 0

  const prevMs = new Map([...prevDurations.byId].map(([id, d]) => [id, d.ms]))
  const prevCredits = attributeListens(prevListens as AttributionListen[], attribution.catalogue, attribution.config)
  const prevTop5 = new Set(rankArtists(aggregateArtists(prevCredits, prevMs), 'plays', 5).map(a => a.mbid ?? a.name))
  const newTopArtist = topArtists.find(a => !prevTop5.has(a.artistMbid ?? a.name))?.name ?? null

  return {
    previousPeriod: { start: prevStart.toISOString(), end: prevEnd.toISOString(), isPartialComparison: false },
    listensDelta: delta,
    listensDeltaPercent: deltaPercent,
    minutesDelta: currentMinutes != null ? currentMinutes - prevMinutes : null,
    minutesDeltaPercent: currentMinutes != null && prevMinutes > 0 ? Math.round(((currentMinutes - prevMinutes) / prevMinutes) * 1000) / 10 : null,
    newTopArtist,
  }
}

function buildEmptyResponse(period: Period, timezone: string): StatsResponse {
  return {
    period: {
      start: period.start.toISOString(),
      end: period.end.toISOString(),
      type: period.type,
      isPartial: period.isPartial,
      trackingStartDate: period.trackingStartDate?.toISOString() ?? null,
    },
    timezone,
    overview: {
      totalListens: 0, estimatedMinutes: null, estimatedHours: null,
      durationCoverage: 0, imputedMinutesShare: 0, cappedListens: 0, skippedListens: 0, uncertainMinutes: 0,
      uniqueTracks: 0, uniqueArtists: 0, collaboratorArtists: 0, creditedOnlyArtists: 0, uniqueAlbums: 0,
      avgDailyListens: 0, avgDailyMinutes: null,
      mostActiveDay: { date: '', listens: 0 },
      mostActiveHour: { hour: 0, listens: 0 },
    },
    topArtists: [], topTracks: [], topAlbums: [],
    rankings: { artists: { minutes: [], plays: [] }, tracks: { plays: [], minutes: [] }, albums: { minutes: [], plays: [] } },
    temporal: { byHour: new Array(24).fill(0), byDayOfWeek: new Array(7).fill(0), byDate: [], heatmap: Array.from({ length: 7 }, () => new Array(24).fill(0)), cumulative: [] },
    discovery: { newArtists: 0, newTracks: 0, newAlbums: 0, newVsReturning: { new: 0, returning: 0 } },
    diversity: { top5SharePercent: 0, top10SharePercent: 0, shannonEntropy: 0, effectiveArtistCount: 0 },
    records: { mostListensInADay: { date: '', listens: 0 }, mostRepeatedTrack: null, longestStreak: null },
    calendar: null,
    comparison: null,
  }
}
