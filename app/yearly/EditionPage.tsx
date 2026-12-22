import { unstable_cache } from 'next/cache'
import { editionAt, newestEdition } from '@/analytics/site/annual/edition'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { createServerClient } from '@/data/database/server'
import { AnnualEdition } from './AnnualEdition'
import { AnnualMasthead } from './AnnualMasthead'
import { Teaser } from './Teaser'
import s from './yearly.module.css'

/** Reading a year takes many queries, so once an hour is enough. The date is part of the key: a new day never shows yesterday's stage. */
const load = unstable_cache(
  (year: number, timezone: string, _today: string) => loadAnnualEdition(createServerClient(), year, timezone),
  ['annual-edition-v1'], { revalidate: 3600 },
)

export async function EditionPage({ year, now, timezone }: { year: number; now: Date; timezone: string }) {
  const edition = editionAt(year, now, timezone)
  const newest = newestEdition(now, timezone)
  if (edition.stage === 'locked') return <Teaser year={year} newest={newest} />
  const data = await load(year, timezone, edition.today).catch(err => { console.error('Annual edition failed', err); return null })
  if (data) return <AnnualEdition data={data} newest={newest} />
  return (
    <div className="ed-wrap">
      <AnnualMasthead year={year} newest={newest} />
      <p className={s.failed} role="alert">The {year} edition could not be loaded. Please try again in a few minutes.</p>
    </div>
  )
}
