import { unstable_cache } from 'next/cache'
import { readJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'
import { monthFile, yearFile, type SessionDetail, type SessionMonth, type SessionYear } from './behaviour'
import { publishable, type Envelope, type Feature, type Results } from './schemas'

/** A private Storage bucket with one file per model, written by data/jobs/observatory.ts. */
export const BUCKET = 'observatory'
/** Listening States has a file of its own since version 2, so that the site before it kept its result until the new page was there. */
export const fileOf = (feature: Feature) => (feature === 'listening_states' ? 'listening_sessions.json' : `${feature}.json`)

/** Models that publish. Add the next one here. */
export const LIVE = ['obsession_analysis', 'musical_universe', 'wrapped_forecast', 'listening_states'] as const

const saved = unstable_cache(
  async (feature: Feature) => readJson<unknown>(createServerClient(), BUCKET, fileOf(feature)),
  ['observatory-results-v3'], { revalidate: 3600 })

/** OBSERVATORY_LOCAL=folder: look at files made with `observatory.ts --local`, before anything is uploaded. Undefined when the folder does not hold this one. */
export async function localFile<T>(name: string): Promise<T | undefined> {
  const folder = process.env.OBSERVATORY_LOCAL
  if (!folder) return undefined
  const { existsSync, readFileSync } = await import('node:fs')
  const path = `${folder}/${name}`
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as T : undefined
}

/** A draft that failed its test is shown too, and the page marks it as one. */
function draftOf(feature: Feature, draft: Envelope): Envelope | null {
  const e = publishable(feature, { ...draft, validation: { ...draft.validation, passed: true } })
  return e && { ...e, validation: draft.validation }
}

/**
 * One published result, or null when there is none. Throws when the storage does not answer:
 * visitors to a page prepared ahead then keep the one made before.
 */
export async function readResult<F extends Feature>(feature: F): Promise<Envelope<F> | null> {
  const draft = await localFile<Envelope>(fileOf(feature))
  return (draft ? draftOf(feature, draft) : publishable(feature, await saved(feature))) as Envelope<F> | null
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

// ─── The sessions behind Listening States ────────────────────────────────────

const savedSessions = unstable_cache(
  async (name: string) => readJson<unknown>(createServerClient(), BUCKET, name),
  ['observatory-sessions-v1'], { revalidate: 3600 })
const sessionFile = async <T>(name: string) => (await localFile<T>(name) ?? await savedSessions(name)) as T | null

/** Null when there is none; throws when the storage does not answer. */
export const readSessionYear = (year: string) => sessionFile<SessionYear>(yearFile(year))
export async function readSession(id: string): Promise<SessionDetail | null> {
  return (await sessionFile<SessionMonth>(monthFile(id.slice(0, 7))))?.sessions.find(x => x.id === id) ?? null
}
