import { unstable_cache } from 'next/cache'
import { readJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'
import type { GenreId } from '../eras/taxonomy'
import { BUCKET } from './store'

/** Written by analytics/models/evaluate.py: how each model did on listening it had not seen. */
export interface Evaluations {
  schema_version: 1
  generated_at: string
  /** Each quarter's mix of genres as a point: see evaluate_journey(). Null with too few quarters. */
  journey: {
    quarters: Array<{ id: string; x: number; y: number }>
    /** The genre furthest above its usual share in each year. */
    years: Array<{ year: number; genre: GenreId; share: number; usual: number }>
    /** What each component explains, and the genres that pull hardest to either end. */
    axes: Array<{ explained: number; low: GenreId; high: GenreId }>
  } | null
  eras: {
    points: Array<{ date: string; d60: number; d90: number; d120: number }>
    agreement: { d60: number; d120: number }
    beyond_chance: { dates: number; of: number }
    period: [string, string]
  }
  obsession: {
    seen_weeks: number
    /** Shares of the peak week, 1 = as many plays as at the peak. */
    weeks: Array<{ day: number; observed: number; predicted: number; low: number | null; high: number | null; each: number[] }>
    errors: { model: number; average: number; 'last week': number; 'half of last week': number }
    inside_range: number
    tested: number
    period: [string, string]
  }
  forecast: {
    months: Array<{ month: number } & Guesses>
    errors: Guesses
    inside_range: number
    tested: number
    years: [number, number]
    until: string
  }
}
interface Guesses { model: number; daily_average: number; seasonal: number; last_8_weeks: number }

export const EVALUATIONS_FILE = 'evaluations.json'

/** The file, or null when it is missing a part. */
export function readable(x: unknown): Evaluations | null {
  const e = x as Evaluations | null
  return e?.schema_version === 1 && e.journey !== undefined && e.eras?.points.length > 1 && e.obsession?.weeks.length > 1 && e.forecast?.months.length > 1 ? e : null
}

const saved = unstable_cache(
  async () => readJson<unknown>(createServerClient(), BUCKET, EVALUATIONS_FILE),
  ['evaluations-v2'], { revalidate: 3600 })

/** Null when there is none or it cannot be read: the notes then say that results are forthcoming. */
export async function loadEvaluations(): Promise<Evaluations | null> {
  try {
    const folder = process.env.OBSERVATORY_LOCAL
    if (!folder) return readable(await saved())
    const { readFile } = await import('node:fs/promises')
    return readable(JSON.parse(await readFile(`${folder}/${EVALUATIONS_FILE}`, 'utf8')))
  } catch (err) { console.error('The evaluations could not be read', err); return null }
}
