// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

/**
 * Ready-made JSON files in private Supabase Storage buckets, for pages that only draw a finished result.
 * Null when the file does not exist yet; throws on any other failure, so an outage is never taken for "no data".
 */
export async function readJson<T>(db: DB, bucket: string, name: string): Promise<T | null> {
  const { data, error } = await db.storage.from(bucket).download(name)
  if (error) {
    const status = Number(error.status ?? error.statusCode ?? error.originalError?.status)
    if (status === 404 || status === 400 || /not found/i.test(error.message ?? '')) return null
    throw new Error(`Reading ${name} failed: ${error.message}`)
  }
  return JSON.parse(await data.text()) as T
}

/** `replace` false: an existing file is an error, for what must never change. */
export async function writeJson(db: DB, bucket: string, name: string, value: unknown, replace = true): Promise<void> {
  await db.storage.createBucket(bucket, { public: false }) // an existing bucket is left as it is
  const { error } = await db.storage.from(bucket).upload(name, JSON.stringify(value), { upsert: replace, contentType: 'application/json' })
  if (error) throw new Error(`Saving ${name} failed: ${error.message}`)
}
