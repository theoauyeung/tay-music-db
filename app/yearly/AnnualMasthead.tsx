import Link from 'next/link'
import { FIRST_EDITION } from '@/analytics/site/annual/edition'
import { Masthead } from '@/app/components/Masthead'
import s from './yearly.module.css'

/** The masthead with arrows between editions. Without `newest` (the preview) there are none. */
export function AnnualMasthead({ year, newest }: { year: number; newest?: number }) {
  const arrow = (to: number, glyph: string, name: string) => newest && to >= FIRST_EDITION && to <= newest
    ? <Link href={`/yearly/${to}`} aria-label={`${name} year, ${to}`} className={s.arrow}>{glyph}</Link>
    : <span aria-hidden className={`${s.arrow} ${s.arrowOff}`}>{glyph}</span>
  return (
    <Masthead current="yearly" issue={`THE ANNUAL EDITION · ${year}`}>
      <div className={s.years}>{arrow(year - 1, '‹', 'Previous')}<span>{year}</span>{arrow(year + 1, '›', 'Next')}</div>
    </Masthead>
  )
}
