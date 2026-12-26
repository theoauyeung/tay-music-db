/**
 * Where the editions are kept: a private storage bucket, apart from the listening tables.
 * Two files each: what the page shows, and every artist and song. A final edition is
 * uploaded without permission to replace, so storage itself refuses a second one.
 */
import { readJson, writeJson } from '@/data/database/json-files'
import type { Kept } from './editions'
import type { LifetimeArchive, LifetimeEdition } from './types'

export const BUCKET = 'lifetime'
export const fileOf = ({ year, status }: Kept) => `${year}${status === 'final' ? '' : '-preliminary'}.json`
export const archiveOf = (e: Kept) => fileOf(e).replace('.json', '-archive.json')

/** The editions among some file names. An edition exists once its page file does, which is written last. */
export function editionsIn(names: string[]): Kept[] {
  return names.flatMap(n => { const m = /^(\d{4})(-preliminary)?\.json$/.exec(n); return m ? [{ year: Number(m[1]), status: m[2] ? 'preliminary' as const : 'final' as const }] : [] })
}

export interface LifetimeStore {
  list(): Promise<Kept[]>
  edition(e: Kept): Promise<LifetimeEdition | null>
  archive(e: Kept): Promise<LifetimeArchive | null>
  save(edition: LifetimeEdition, archive: LifetimeArchive): Promise<void>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lifetimeStore(db: any): LifetimeStore {
  return {
    async list() {
      const { data, error } = await db.storage.from(BUCKET).list('', { limit: 1000 })
      if (error && !/not found/i.test(error.message ?? '')) throw new Error(`Listing the editions failed: ${error.message}`)
      return editionsIn((data ?? []).map((f: { name: string }) => f.name))
    },
    edition: e => readJson<LifetimeEdition>(db, BUCKET, fileOf(e)),
    archive: e => readJson<LifetimeArchive>(db, BUCKET, archiveOf(e)),
    async save(edition, archive) {
      // The first file may be left from a run that broke off; only the second one makes the edition
      if (edition.status === 'final' && await readJson(db, BUCKET, fileOf(edition))) throw new Error(`The ${edition.year} edition is final and cannot be replaced`)
      await writeJson(db, BUCKET, archiveOf(edition), archive)
      await writeJson(db, BUCKET, fileOf(edition), edition, edition.status !== 'final')
    },
  }
}
