import { unstable_cache } from 'next/cache'
import { readJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'
import { publishable, type Envelope, type Feature, type Results } from './schemas'

/** A private Storage bucket with one file per model, written by data/jobs/observatory.ts. */
export const BUCKET = 'observatory'
export const fileOf = (feature: Feature) => `${feature}.json`

/** Models that publish. Add the next one here. */
export const LIVE = ['obsession_analysis', 'musical_universe', 'wrapped_forecast', 'listening_states'] as const

const saved = unstable_cache(
  async (feature: Feature) => readJson<unknown>(createServerClient(), BUCKET, fileOf(feature)),
  ['observatory-results-v2'], { revalidate: 3600 })

/**
 * OBSERVATORY_LOCAL=folder: look at files made with `observatory.ts --local`, before anything is uploaded.
 * A draft that failed its test is shown there too, and the page marks it as one.
 */
async function local(folder: string, feature: Feature): Promise<Envelope | null> {
  const { readFile } = await import('node:fs/promises')
  const draft = JSON.parse(await readFile(`${folder}/${fileOf(feature)}`, 'utf8')) as Envelope
  const e = publishable(feature, { ...draft, validation: { ...draft.validation, passed: true } })
  return e && { ...e, validation: draft.validation }
}

/**
 * One published result, or null when there is none. Throws when the storage does not answer:
 * visitors to a page prepared ahead then keep the one made before.
 */
export async function readResult<F extends Feature>(feature: F): Promise<Envelope<F> | null> {
  const folder = process.env.OBSERVATORY_LOCAL
  return (folder ? await local(folder, feature) : publishable(feature, await saved(feature))) as Envelope<F> | null
}

/** One published result, or null when there is none or it cannot be read. */
export async function loadResult<F extends Feature>(feature: F): Promise<Envelope<F> | null> {
  try { return await readResult(feature) } catch (err) { console.error(`Observatory result ${feature} could not be read`, err); return null }
}

/** All results, for the overview. One that is not published is left out, and its study shows as still collecting. Throws like readResult. */
export async function loadResults(): Promise<Results> {
  const found = await Promise.all(LIVE.map(async feature => [feature, await readResult(feature)] as const))
  return Object.fromEntries(found.filter(([, e]) => e)) as Results
}
