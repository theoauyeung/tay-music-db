import { unstable_cache } from 'next/cache'
import { readJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'
import { publishable, type Envelope, type Feature, type Results } from './schemas'

/** A private Storage bucket with one file per model, written by data/jobs/observatory.ts. */
export const BUCKET = 'observatory'
export const fileOf = (feature: Feature) => `${feature}.json`

/** Models that publish. Add the next one here. */
export const LIVE = ['obsession_analysis', 'musical_universe', 'wrapped_forecast'] as const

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

/** Results for the Observatory page. One that cannot be read is left out, and its study shows as still collecting. */
export async function loadResults(): Promise<Results> {
  const folder = process.env.OBSERVATORY_LOCAL
  const found = await Promise.all(LIVE.map(async feature => {
    try {
      const e = folder ? await local(folder, feature) : publishable(feature, await saved(feature))
      return e ? { [feature]: e } : {}
    } catch (err) { console.error(`Observatory result ${feature} could not be read`, err); return {} }
  }))
  return Object.assign({}, ...found) as Results
}
