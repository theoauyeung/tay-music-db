import type { EraArchive, EraMeta } from './types'

/** A private Supabase Storage bucket: the chapters are one ready-made file, not rows to query. */
const BUCKET = 'eras'
export const ARCHIVE_FILE = 'archive.json', META_FILE = 'metadata.json'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

/** Null when the file does not exist yet; throws on any other failure, so an outage is never taken for "no data". */
export async function readFile<T extends EraArchive | EraMeta>(db: DB, name: string): Promise<T | null> {
  const { data, error } = await db.storage.from(BUCKET).download(name)
  if (error) {
    const status = Number(error.status ?? error.statusCode ?? error.originalError?.status)
    if (status === 404 || status === 400 || /not found/i.test(error.message ?? '')) return null
    throw new Error(`Reading ${name} failed: ${error.message}`)
  }
  return JSON.parse(await data.text()) as T
}

export async function writeFile(db: DB, name: string, value: EraArchive | EraMeta): Promise<void> {
  await db.storage.createBucket(BUCKET, { public: false }) // an existing bucket is left as it is
  const { error } = await db.storage.from(BUCKET).upload(name, JSON.stringify(value), { upsert: true, contentType: 'application/json' })
  if (error) throw new Error(`Saving ${name} failed: ${error.message}`)
}
