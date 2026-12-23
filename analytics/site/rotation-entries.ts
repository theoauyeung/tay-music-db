/**
 * What entered rotation in a week or month. A song or artist is listed only if all of it
 * happened in that period: the first play, or the return after a break, and enough plays
 * to meet the rule (analytics/models/rotation.py). A finished period keeps its list. The file is prepared once a day by data/jobs/rotation-entries.ts.
 */
export const ROTATION_BUCKET = 'rotation', ROTATION_FILE = 'entries.json'

export interface RotationEntry {
  kind: 'new' | 'back'
  entity_type: 'track' | 'artist'
  entity_id: string
  name: string
  artist_name: string
  /** Local days: when the rule was first met (monthly page), when the week's lower bar was met
   *  within the week it started in (weekly page), and the first play or the first after the break. */
  entered: string | null
  entered_week: string | null
  started: string
  /** Length of the break; null when new. */
  away_days: number | null
  /** Plays per day in the 30 days from `started`. */
  days: Record<string, number>
  image_url: string | null
}
export interface RotationFile { version: 1; through: string; entries: RotationEntry[] }

export interface RotationItem { id: string; name: string; artist: string; started: string; awayDays: number | null; plays: number; imageUrl: string | null }
export interface RotationLists { new: RotationItem[]; back: RotationItem[] }
export interface PeriodRotation { through: string; songs: RotationLists; artists: RotationLists }

/** Entries that started and met the rule from `from` to `to`, both included, most played first. Only plays in the period count. */
export function rotationIn(file: RotationFile, from: string, to: string, unit: 'week' | 'month'): PeriodRotation {
  const inTime = (e: RotationEntry) => {
    const entered = unit === 'week' ? e.entered_week : e.entered
    return e.started >= from && !!entered && entered <= to
  }
  const list = (type: RotationEntry['entity_type'], kind: RotationEntry['kind']) => file.entries
    .filter(e => e.entity_type === type && e.kind === kind && inTime(e))
    .map((e): RotationItem => ({
      id: e.entity_id, name: e.name, artist: e.artist_name, started: e.started, awayDays: e.away_days, imageUrl: e.image_url,
      plays: Object.entries(e.days).reduce((n, [day, plays]) => n + (day <= to ? plays : 0), 0),
    }))
    .sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name))
  const lists = (type: RotationEntry['entity_type']) => ({ new: list(type, 'new'), back: list(type, 'back') })
  return { through: file.through, songs: lists('track'), artists: lists('artist') }
}
