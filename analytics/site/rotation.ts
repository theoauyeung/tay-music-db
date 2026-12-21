import { getAnalyticsConfig } from '@/data/database/settings'
import type { RotationSnapshot } from '@/data/database/types'

/** Written by analytics/models/rotation.py after each completed run: "YYYY-MM-DD" (archive timezone). */
export const ROTATION_LAST_RUN_KEY = 'rotation.last_run'
/** Beyond this the daily job is broken, and old results would be presented as current. */
const MAX_AGE_DAYS = 7

/**
 * The date of the results to show. Not simply today: the day changes at midnight
 * UTC, hours before the daily job has run. Nor the newest saved rows: a run in
 * which nothing qualifies saves none.
 */
export function currentSnapshotDate(lastRun: unknown, now: Date): string | null {
  if (typeof lastRun !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(lastRun)) return null
  const age = (now.getTime() - Date.parse(`${lastRun}T00:00:00Z`)) / 86_400_000
  return age <= MAX_AGE_DAYS + 1 ? lastRun : null
}

/** New and Back in Rotation from the last completed daily run, best first. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadRotation(db: any, now = new Date()): Promise<{ new: RotationSnapshot[]; back: RotationSnapshot[] }> {
  const date = currentSnapshotDate(await getAnalyticsConfig(ROTATION_LAST_RUN_KEY), now)
  if (!date) return { new: [], back: [] }
  const { data, error } = await db.from('rotation_snapshots').select('*').eq('snapshot_date', date).order('rank', { ascending: true })
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as RotationSnapshot[]
  return { new: rows.filter(r => r.rotation_type === 'new'), back: rows.filter(r => r.rotation_type === 'back') }
}
