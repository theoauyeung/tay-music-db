/**
 * Where the hundred is kept: a private storage bucket, apart from the listening tables.
 * Every publication is one new numbered file. The highest number is the list visitors see,
 * so they get the old one or the new one, never a mixture, and every earlier one remains.
 * Storage refuses to write a number twice: of two editors publishing at once, one is told.
 */
import { readJson, writeJson } from '@/data/database/json-files'
import type { Collection } from './collection'

/** HUNDRED_BUCKET: another bucket, for trying the editor out without touching the published list. */
export const bucket = () => process.env.HUNDRED_BUCKET || 'hundred'
const FOLDER = 'versions'
const fileOf = (version: number) => `${FOLDER}/${String(version).padStart(6, '0')}.json`

export interface Version { version: number; published_at: string }
export class Conflict extends Error {}
export const isTaken = (e: unknown) => /already exists|duplicate/i.test((e as Error)?.message ?? '')

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

/** Newest first. */
export async function versions(db: DB, limit = 50): Promise<Version[]> {
  const { data, error } = await db.storage.from(bucket()).list(FOLDER, { limit, sortBy: { column: 'name', order: 'desc' } })
  if (error) {
    if (/not found/i.test(error.message ?? '')) return []
    throw new Error(`Listing the versions failed: ${error.message}`)
  }
  return (data ?? []).flatMap((f: { name: string; created_at: string }) => {
    const m = /^(\d{6})\.json$/.exec(f.name)
    return m ? [{ version: Number(m[1]), published_at: f.created_at }] : []
  })
}
export const readVersion = (db: DB, version: number) => readJson<Collection>(db, bucket(), fileOf(version))

/** What visitors see; null before the first publication. */
export async function current(db: DB): Promise<Collection | null> {
  const [last] = await versions(db, 1)
  if (!last) return null
  const found = await readVersion(db, last.version)
  if (!found) throw new Error(`Version ${last.version} is missing`)
  return found
}

export async function publish(db: DB, next: Collection): Promise<void> {
  try { await writeJson(db, bucket(), fileOf(next.version), next, false) }
  catch (e) { throw isTaken(e) ? new Conflict('Someone published another version') : e }
}
