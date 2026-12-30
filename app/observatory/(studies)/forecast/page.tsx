import type { Metadata } from 'next'
import { readResult } from '@/analytics/site/observatory/store'
import { Collecting, statusOf } from '@/app/observatory/StudyPage'
import { studyOf } from '@/app/observatory/studies'
import { NOTES } from '@/app/methodology/notes'
import { thisYear } from './clock'
import { opening, readSeason, readWaiting } from './data'
import { ForecastView } from './ForecastView'
import { Head } from './pieces'
import { Waiting } from './Waiting'
import { movesOf } from './words'
import s from './forecast.module.css'

const study = studyOf('forecast')
export const metadata: Metadata = { title: `${study.title} · The Observatory`, description: study.summary }

export default async function ForecastPage() {
  const [e, season, waiting] = await Promise.all([readResult('wrapped_forecast'), readSeason(), readWaiting()])
  if (waiting && !(e && e.result.year >= thisYear())) return <Waiting until={waiting} />
  // The archive belongs to the forecast on show only when both are of the same year
  const own = e && season?.year.year === e.result.year ? season : null
  return (
    <article className={s.article}>
      <Head label="01 / PROBABILISTIC FORECASTING" title={study.title} line={NOTES.find(n => n.id === 'forecast')!.question}><p className={s.small}>{statusOf(e)}</p></Head>
      {e ? <ForecastView result={e.result} season={own && opening(own)} moves={own ? movesOf(own.year) : []} /> : <Collecting study={study} />}
    </article>
  )
}
