import { notFound } from 'next/navigation'
import { Masthead } from '@/app/components/Masthead'
import { entryOf } from './entry'
import { Lifetime } from './Lifetime'
import { editions } from './load'
import s from './lifetime.module.css'

/** One edition, or the newest. The page only reads what data/jobs/lifetime.ts has published. */
export async function LifetimePage({ year }: { year?: number }) {
  const all = await editions().catch(err => { console.error('Lifetime failed', err); return [] })
  if (!all.length) {
    return (
      <div className="ed-wrap">
        <Masthead current="lifetime" issue="THE LIFETIME EDITION" />
        <p className={s.failed} role="alert">The lifetime edition could not be loaded. Please try again in a few minutes.</p>
      </div>
    )
  }
  const edition = year ? all.find(e => e.year === year) : all[0]
  if (!edition) notFound()
  return <Lifetime key={edition.year} edition={edition} editions={all.map(entryOf)} />
}
