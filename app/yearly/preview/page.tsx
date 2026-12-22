import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { editionAt } from '@/analytics/site/annual/edition'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { AnnualEdition } from '../AnnualEdition'
import { Teaser } from '../Teaser'
import s from '../yearly.module.css'
import { MOCK_TIMEZONE, mockDb, STAGES, withDrawings, type Stage } from './mock'

export const metadata: Metadata = { title: 'Design preview · The Annual Edition', robots: { index: false } }
export const dynamic = 'force-dynamic'

/** Development only: the annual edition at four moments of an invented 2027. */
export default async function YearlyPreview({ searchParams }: { searchParams: Promise<{ stage?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound()
  const { stage: asked } = await searchParams
  const stage: Stage = asked && Object.hasOwn(STAGES, asked) ? asked as Stage : 'july'
  const { now } = STAGES[stage]
  const locked = editionAt(2027, now, MOCK_TIMEZONE).stage === 'locked'
  const data = locked ? null : withDrawings(await loadAnnualEdition(mockDb(now), 2027, MOCK_TIMEZONE, now))
  // Its months are not today's, so they open nothing.
  if (data) data.months = data.months.map(m => ({ ...m, link: null }))
  return (
    <>
      <div className={s.banner} role="note">
        <div>
          <span><strong>Design preview, mock data.</strong> Every artist, song and number here is invented.</span>
          <nav aria-label="Preview stage">
            {(Object.keys(STAGES) as Stage[]).map(k => <Link key={k} href={`/yearly/preview?stage=${k}`} aria-current={k === stage ? 'page' : undefined}>{STAGES[k].name} ({STAGES[k].note})</Link>)}
          </nav>
        </div>
      </div>
      {data ? <AnnualEdition key={stage} data={data} /> : <Teaser year={2027} />}
    </>
  )
}
