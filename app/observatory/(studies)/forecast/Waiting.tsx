import Link from 'next/link'
import type { Waiting as Until } from './data'
import { Head } from './pieces'
import s from './forecast.module.css'

/** What the plain addresses show in January, as the annual edition does. `page`: the same page of the year before. */
export function Waiting({ until: { year, opened, previous }, page = '' }: { until: Until; page?: string }) {
  return (
    <article className={s.article}>
      <Head label="YEAR-END FORECAST" title={`The forecast of ${year}.`}
        line={opened ? 'The first forecast of the year is on its way.' : 'Opens on 1 February, once January has been heard. From then on it is updated every week.'} />
      {previous && <p className={s.lead}><Link href={`/observatory/forecast/${previous}${page}`} className={s.button}>Look back at {previous}</Link></p>}
    </article>
  )
}
