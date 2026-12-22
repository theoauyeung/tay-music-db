import { createServerClient } from './server'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any
/** PostgREST's code for .single() finding nothing. */
const NO_ROW = 'PGRST116'

export async function getAppSetting(key: string): Promise<string | null> {
  const db = createServerClient()
  const { data } = await db.from('app_settings').select('value').eq('key', key).single()
  return data?.value ?? null
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  const db = createServerClient()
  await db.from('app_settings').upsert({ key, value, updated_at: new Date().toISOString() })
}

export async function getTimezone(): Promise<string> {
  return (await getAppSetting('timezone')) ?? 'America/Los_Angeles'
}

export async function getAnalyticsConfig<T = unknown>(key: string, db: DB = createServerClient()): Promise<T | null> {
  const { data, error } = await db.from('analytics_config').select('value').eq('key', key).single()
  // No row means the default applies; any other failure must not pass for one, as results are saved
  if (error && error.code !== NO_ROW) throw new Error(error.message)
  return (data?.value as T) ?? null
}

export async function getAnalyticsConfigNumber(key: string, fallback: number, db: DB = createServerClient()): Promise<number> {
  const val = await getAnalyticsConfig<number>(key, db)
  return typeof val === 'number' ? val : fallback
}

// Cold-start threshold helpers
export async function getColdStartStatus(): Promise<{
  newInRotation: boolean
  backInRotation: boolean
  musicalEras: boolean
  daysOfHistory: number
  spotifyHistoryMonths: number
}> {
  const db = createServerClient()

  const [
    newDays, backDays, eraDays, eraMinListens, spotifyMinMonths,
  ] = await Promise.all([
    getAnalyticsConfigNumber('cold_start.new_in_rotation_days', 45),
    getAnalyticsConfigNumber('cold_start.back_in_rotation_days', 60),
    getAnalyticsConfigNumber('cold_start.musical_eras_days', 90),
    getAnalyticsConfigNumber('cold_start.musical_eras_min_weekly_listens', 20),
    getAnalyticsConfigNumber('cold_start.spotify_history_min_months', 3),
  ])

  // Get earliest listen date
  const { data: earliest } = await db
    .from('listens')
    .select('listened_at')
    .order('listened_at', { ascending: true })
    .limit(1)
    .single()

  if (!earliest) {
    return { newInRotation: false, backInRotation: false, musicalEras: false, daysOfHistory: 0, spotifyHistoryMonths: 0 }
  }

  const daysOfHistory = Math.floor(
    (Date.now() - new Date(earliest.listened_at).getTime()) / (1000 * 60 * 60 * 24)
  )

  // Check Spotify history span
  const { data: spotifyEarliest } = await db
    .from('listens')
    .select('listened_at')
    .eq('source', 'spotify_history')
    .order('listened_at', { ascending: true })
    .limit(1)
    .single()

  const { data: spotifyLatest } = await db
    .from('listens')
    .select('listened_at')
    .eq('source', 'spotify_history')
    .order('listened_at', { ascending: false })
    .limit(1)
    .single()

  const spotifyHistoryMonths = spotifyEarliest && spotifyLatest
    ? (new Date(spotifyLatest.listened_at).getTime() - new Date(spotifyEarliest.listened_at).getTime()) / (1000 * 60 * 60 * 24 * 30)
    : 0

  const spotifyUnlocks = spotifyHistoryMonths >= spotifyMinMonths

  // Check weekly average for eras
  const { data: weeklyCheck } = await db.rpc('get_avg_weekly_listens').single()
  const avgWeekly = (weeklyCheck as { avg_weekly: number } | null)?.avg_weekly ?? 0
  const eraVolumeOk = avgWeekly >= eraMinListens

  return {
    newInRotation: spotifyUnlocks || daysOfHistory >= newDays,
    backInRotation: spotifyUnlocks || daysOfHistory >= backDays,
    musicalEras: spotifyUnlocks || (daysOfHistory >= eraDays && eraVolumeOk),
    daysOfHistory,
    spotifyHistoryMonths,
  }
}
