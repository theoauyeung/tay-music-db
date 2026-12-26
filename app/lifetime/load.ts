import { unstable_cache } from 'next/cache'
import { register, type Kept } from '@/analytics/site/lifetime/editions'
import { visible, visibleEdition } from '@/analytics/site/lifetime/hidden'
import { archiveOf, editionsIn, fileOf, lifetimeStore } from '@/analytics/site/lifetime/store'
import type { LifetimeArchive } from '@/analytics/site/lifetime/types'
import { createServerClient } from '@/data/database/server'

/** LIFETIME_LOCAL_DIR: a preview of files made with `lifetime.ts --local`, before anything is uploaded. */
const LOCAL = process.env.LIFETIME_LOCAL_DIR
const local = async (name: string) => JSON.parse(await (await import('fs/promises')).readFile(`${LOCAL}/${name}`, 'utf8'))
const HOUR = 3600

const listed = unstable_cache(async () => register(await lifetimeStore(createServerClient()).list()), ['lifetime-editions-v1'], { revalidate: HOUR })
const saved = unstable_cache(async (e: Kept) => {
  const store = lifetimeStore(createServerClient())
  const [edition, archive] = await Promise.all([store.edition(e), store.archive(e)])
  if (!edition || !archive) throw new Error(`${fileOf(e)} is missing`) // an error is not cached
  return visibleEdition(edition, archive)
}, ['lifetime-edition-v2'], { revalidate: HOUR })

type ShownEdition = ReturnType<typeof visibleEdition>
/** Newest first. */
export async function editions(): Promise<ShownEdition[]> {
  const kept = LOCAL ? register(editionsIn(await (await import('fs/promises')).readdir(LOCAL))) : await listed()
  return Promise.all(kept.map(e => (LOCAL ? Promise.all([local(fileOf(e)), local(archiveOf(e))]).then(([a, b]) => visibleEdition(a, b)) : saved(e))))
}

/** Too large for Next's cache, so the server keeps it in memory between searches. */
const archives = new Map<string, { at: number; archive: Promise<LifetimeArchive | null> }>()
export async function archiveFor(year: number): Promise<LifetimeArchive | null> {
  const e = LOCAL ? (await editions()).find(x => x.year === year) : (await listed()).find(x => x.year === year)
  if (!e) return null
  const name = archiveOf(e), had = archives.get(name)
  if (had && Date.now() - had.at < HOUR * 1000) return had.archive
  const archive: Promise<LifetimeArchive | null> = (LOCAL ? local(name) as Promise<LifetimeArchive> : lifetimeStore(createServerClient()).archive(e)).then(a => a && visible(a))
  archives.set(name, { at: Date.now(), archive })
  archive.catch(() => archives.delete(name))
  return archive
}
