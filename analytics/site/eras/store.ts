import { readJson, writeJson } from '@/data/database/json-files'
import type { EraArchive, EraMeta } from './types'

/** A private Supabase Storage bucket: the chapters are one ready-made file, not rows to query. */
const BUCKET = 'eras'
export const ARCHIVE_FILE = 'archive.json', META_FILE = 'metadata.json'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any

export const readFile = <T extends EraArchive | EraMeta>(db: DB, name: string) => readJson<T>(db, BUCKET, name)
export const writeFile = (db: DB, name: string, value: EraArchive | EraMeta) => writeJson(db, BUCKET, name, value)
