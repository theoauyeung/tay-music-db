import Link from 'next/link'
import { editionName, FIRST_EDITION } from '@/analytics/site/annual/edition'
import { AnnualMasthead } from './AnnualMasthead'
import s from './yearly.module.css'

/** What an edition shows until its first month is over. Without `newest` it is the preview's own, which needs no link to itself. */
export function Teaser({ year, newest }: { year: number; newest?: number }) {
  return (
    <div className="ed-wrap">
      <AnnualMasthead year={year} newest={newest} />
      <main className={s.teaser}>
        <h1 className={s.year}>{year}.</h1>
        <p className={s.subtitle}>{editionName(year)}</p>
        <p className={s.teaserText}>Opens on 1 February, with January as its first chapter. It then grows month by month until the year is complete.</p>
        <p className={s.teaserLinks}>
          {newest && <Link href="/yearly/preview" className={s.button}>See a sample edition</Link>}
          <Link href="/monthly" className={s.link}>Read this month’s edition →</Link>
          {year > FIRST_EDITION && <Link href={`/yearly/${year - 1}`} className={s.link}>Back to {year - 1} →</Link>}
        </p>
      </main>
    </div>
  )
}
