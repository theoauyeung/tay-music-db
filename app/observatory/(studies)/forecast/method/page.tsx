import type { Metadata } from 'next'
import Link from 'next/link'
import { loadEvaluations } from '@/analytics/site/observatory/evaluations'
import { readResult } from '@/analytics/site/observatory/store'
import { readSeason } from '../data'
import { Head } from '../pieces'
import { chance } from '../words'
import s from '../forecast.module.css'
import { Chapters } from './Chapters'

export const metadata: Metadata = { title: 'How we predict the year · Year-End Forecast', description: 'Inside the TAY Music DB forecasting model.' }

export default async function MethodPage() {
  const [season, evaluations, e] = await Promise.all([readSeason(), loadEvaluations(), readResult('wrapped_forecast')])
  const newest = season?.year.forecasts.at(-1), running = season?.outcome?.running ?? []
  // Whole weeks only: the last point can be a few days after the one before
  const weeks = running.slice(1).map(([date, v], i) => ({ date, minutes: v - running[i][1], days: Math.round((Date.parse(date) - Date.parse(running[i][0])) / 86_400_000) })).filter(w => w.days === 7).slice(-12)
  return (
    <article className={s.article}>
      <Head label="YEAR-END FORECAST" title="How we predict the year." line="Inside the TAY Music DB forecasting model." />
      <Chapters weeks={weeks.map(({ date, minutes }) => ({ date, minutes }))} settings={newest?.settings ?? null} tested={evaluations?.forecast ?? null}
        held={(name => { const c = e?.validation.checks.find(x => x.name === name); return c ? chance(c.value) : null })('Top 10 artists inside their 80% range')} />
      <p className={s.small}>With all formulas and sources: <Link href="/methodology#forecast">the research note</Link>. How earlier forecasts did: <Link href="/observatory/forecast/record">Track Record</Link>.</p>
    </article>
  )
}
