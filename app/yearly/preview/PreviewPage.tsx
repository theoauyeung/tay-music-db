import Link from 'next/link'
import { editionAt } from '@/analytics/site/annual/edition'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { AnnualEdition } from '../AnnualEdition'
import { Teaser } from '../Teaser'
import s from '../yearly.module.css'
import { MOCK_TIMEZONE, mockDb, STAGES, withDrawings, type Stage } from './mock'

export const DEFAULT_STAGE: Stage = 'july'

/** The annual edition at one moment of an invented 2027. It reads nothing from the archive. */
export async function PreviewPage({ stage }: { stage: Stage }) {
  const { now } = STAGES[stage]
  const locked = editionAt(2027, now, MOCK_TIMEZONE).stage === 'locked'
  const data = locked ? null : withDrawings(await loadAnnualEdition(mockDb(now), 2027, MOCK_TIMEZONE, now))
  // Its months are not today's, so they open nothing.
  if (data) data.months = data.months.map(m => ({ ...m, link: null }))
  return (
    <>
      <div className={s.banner} role="note">
        <div>
          <span><strong>Design preview.</strong> Every artist, song and number on this page is invented. <Link href="/yearly" className={s.link}>Back to the real page</Link></span>
          <nav aria-label="Preview stage">
            {(Object.keys(STAGES) as Stage[]).map(k => <Link key={k} href={`/yearly/preview/${k}`} aria-current={k === stage ? 'page' : undefined}>{STAGES[k].name} ({STAGES[k].note})</Link>)}
          </nav>
        </div>
      </div>
      {data ? <AnnualEdition key={stage} data={data} /> : <Teaser year={2027} />}
    </>
  )
}
