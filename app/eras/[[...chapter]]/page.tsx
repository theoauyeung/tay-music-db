import type { Metadata } from 'next'
import { unstable_cache } from 'next/cache'
import { notFound } from 'next/navigation'
import { quarterOf } from '@/analytics/site/eras/quarters'
import { ARCHIVE_FILE, readFile } from '@/analytics/site/eras/store'
import type { EraArchive } from '@/analytics/site/eras/types'
import { Masthead } from '@/app/components/Masthead'
import { createServerClient } from '@/data/database/server'
import { Eras } from '../Eras'
import s from '../eras.module.css'

// The chapters are worked out once a day by data/jobs/eras.ts; the page only reads the result.
export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ chapter?: string[] }> }

const saved = unstable_cache(async () => {
  const archive = await readFile<EraArchive>(createServerClient(), ARCHIVE_FILE)
  if (!archive) throw new Error('No era archive has been saved yet') // an error is not cached
  return archive
}, ['musical-eras-v1'], { revalidate: 3600 })

/** ERAS_LOCAL_DIR: a preview of files made with `eras.ts --local`, before anything is uploaded. */
async function load(): Promise<EraArchive> {
  const local = process.env.ERAS_LOCAL_DIR
  if (!local) return saved()
  const { readFile: read } = await import('fs/promises')
  return JSON.parse(await read(`${local}/${ARCHIVE_FILE}`, 'utf8'))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const q = quarterOf((await params).chapter?.[0] ?? '')
  return { title: `${q ? `${q.name} ${q.year} · ` : ''}Musical Eras · Tay Music DB`, description: 'The artists, records and sounds that defined different chapters of my life.' }
}

export default async function ErasPage({ params }: Props) {
  const { chapter = [] } = await params
  if (chapter.length > 1 || (chapter[0] && !quarterOf(chapter[0]))) notFound()
  const archive = await load().catch(err => { console.error('Musical Eras failed', err); return null })
  if (!archive) {
    return (
      <div className="ed-wrap">
        <Masthead current="eras" issue="MUSICAL ERAS" />
        <p className={s.failed} role="alert">The chapters could not be loaded. Please try again in a few minutes.</p>
      </div>
    )
  }
  if (chapter[0] && !archive.chapters.some(c => c.id === chapter[0])) notFound()
  return <Eras archive={archive} />
}
