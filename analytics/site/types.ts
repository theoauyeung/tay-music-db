export interface StatsOverview {
  totalListens: number
  estimatedMinutes: number | null
  estimatedHours: number | null
  durationCoverage: number            // 0–1, share of listens with a known track duration
  imputedMinutesShare: number         // 0–1, share of estimated minutes from imputed durations
  cappedListens: number               // listens shortened to the gap since the previous listen
  skippedListens: number              // plays under the minimum (30 s): left out of every figure
  uncertainMinutes: number            // minutes of plays after a break or pause: estimated minutes could be this much too high
  uniqueTracks: number
  /** Artists heard as a primary artist. */
  uniqueArtists: number
  /** Artists heard only as a featured guest. */
  collaboratorArtists: number
  /** Named in credits only (backing vocals, session players): no listening credit. */
  creditedOnlyArtists: number
  uniqueAlbums: number
  avgDailyListens: number
  avgDailyMinutes: number | null
  mostActiveDay: { date: string; listens: number }
  mostActiveHour: { hour: number; listens: number }
}

export interface TopArtist {
  artistMbid: string | null
  name: string
  /** Actual plays the artist appears on (unweighted). Not what Plays ranks by. */
  listens: number
  primaryListens: number
  featuredListens: number
  /** Weighted streams: the Plays ranking score. Never show it as a play count. */
  weightedStreams: number
  /** Weighted minutes: the Minutes ranking score. */
  estimatedMinutes: number | null
  /** Unweighted minutes of every play the artist appears on. */
  appearanceMinutes: number | null
  sharePercent: number
  photoUrl: string | null
  rank: number
  rankChange: number | null
}

export interface TopTrack {
  recordingMbid: string | null
  trackName: string
  artistName: string
  artworkUrl: string | null
  listens: number
  estimatedMinutes: number | null
  rank: number
  rankChange: number | null
}

export interface TopAlbum {
  releaseGroupMbid: string | null
  albumName: string
  artistName: string
  artworkUrl: string | null
  listens: number
  estimatedMinutes: number | null
  uniqueTracks: number
  rank: number
  rankChange: number | null
}

export interface TemporalStats {
  byHour: number[]                    // length 24
  byDayOfWeek: number[]               // length 7, Mon=0
  byDate: Array<{ date: string; listens: number }>
  heatmap: number[][]                 // [7][24]
  cumulative: Array<{ date: string; listens: number }>
}

export interface DiscoveryStats {
  newArtists: number
  newTracks: number
  newAlbums: number
  newVsReturning: { new: number; returning: number }
}

export interface DiversityStats {
  top5SharePercent: number
  top10SharePercent: number
  shannonEntropy: number
  effectiveArtistCount: number
}

export interface PersonalRecords {
  mostListensInADay: { date: string; listens: number }
  mostRepeatedTrack: { trackName: string; artistName: string; listens: number } | null
  longestStreak: { days: number; start: string; end: string } | null
}

export interface CalendarBucket {
  key: string
  /** Inclusive local calendar dates (YYYY-MM-DD), clipped to the period. */
  start: string
  end: string
  /** 'before-tracking': ends before the archive began; 'future': starts after today. */
  state: 'active' | 'future' | 'before-tracking'
  isCurrent: boolean
  /** Estimated minutes, apportioned so buckets sum to overview.estimatedMinutes. */
  minutes: number
  plays: number
  uniqueArtists: number
  uniqueTracks: number
  uniqueAlbums: number
  topArtist: { name: string; photoUrl: string | null; listens: number; minutes: number } | null
  topTrack: { trackName: string; artistName: string; artworkUrl: string | null; listens: number; minutes: number } | null
  topAlbum: { albumName: string; artistName: string; artworkUrl: string | null; listens: number; minutes: number } | null
  /** Where clicking the bucket goes (offset as accepted by /api/stats/[period]). */
  link: { period: 'weekly' | 'monthly'; offset: number } | null
}

export interface ListeningCalendar {
  unit: 'week' | 'day' | 'month'
  buckets: CalendarBucket[]
}

export interface PeriodComparison {
  previousPeriod: { start: string; end: string; isPartialComparison: boolean }
  listensDelta: number
  listensDeltaPercent: number
  minutesDelta: number | null
  minutesDeltaPercent: number | null
  newTopArtist: string | null
}

export interface StatsResponse {
  period: {
    start: string
    end: string
    type: 'year' | 'month' | 'week' | 'range'
    isPartial: boolean
    trackingStartDate: string | null
  }
  /** IANA timezone used for day and hour bucketing. */
  timezone: string
  overview: StatsOverview
  topArtists: TopArtist[]
  topTracks: TopTrack[]
  topAlbums: TopAlbum[]
  /** Both orderings, except for songs, which always go by plays; topArtists/topTracks/topAlbums are the plays ordering. */
  rankings: {
    artists: { minutes: TopArtist[]; plays: TopArtist[] }
    tracks: { plays: TopTrack[] }
    albums: { minutes: TopAlbum[]; plays: TopAlbum[] }
  }
  temporal: TemporalStats
  discovery: DiscoveryStats
  diversity: DiversityStats
  records: PersonalRecords
  calendar: ListeningCalendar | null
  comparison: PeriodComparison | null
}

export interface StatsOptions {
  topN?: number
  timezone?: string
  includeComparison?: boolean
  /** The moment to report from; defaults to the present. */
  now?: Date
}
