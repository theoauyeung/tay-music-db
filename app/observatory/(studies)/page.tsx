import type { Metadata } from 'next'
import Link from 'next/link'
import { loadResults } from '@/analytics/site/observatory/store'
import { Miniature } from '@/app/observatory/Miniature'
import { OldAnchors } from '@/app/observatory/OldAnchors'
import { statusOf } from '@/app/observatory/StudyPage'
import { numberOf, pathOf, STUDIES } from '@/app/observatory/studies'
import { today as now } from './forecast/clock'
import { readSeason, readWaiting } from './forecast/data'
import { ForecastFeature } from './forecast/Feature'
import s from '@/app/observatory/observatory.module.css'

export const metadata: Metadata = {
  title: 'The Observatory · Tay Music DB',
  description: 'An exploration of the patterns behind personal musical taste.',
}

export default async function ObservatoryPage() {
  const [results, season, waiting] = await Promise.all([loadResults(), readSeason(), readWaiting()])
  const today = now()
  return (
    <>
      <OldAnchors />
      <section className={s.opening}>
        <div>
          <h1>The Observatory.</h1>
          <p className={s.subtitle}>An exploration of the patterns behind personal musical taste.</p>
        </div>
        <div className={s.intro}>
          <p>The listening pages describe what I listen to. The Observatory, the research side of Tay Music DB, asks what lies beneath: the patterns, relationships and dynamics of my listening, and how they evolve. Each study does so with a statistical model of its own.</p>
          <p>How the models work and how they are tested: <Link href="/methodology" className={s.link}>Methodology</Link></p>
        </div>
      </section>
      <ForecastFeature results={results} season={season} waiting={waiting} today={today} />
      <div className={s.studies}>
        {STUDIES.filter(x => x.anchor !== 'forecast').map(x => (
          <article key={x.anchor} className={s.entry}>
            <p className={s.label}>{numberOf(x)} / {x.field.toUpperCase()}</p>
            <h2><Link href={pathOf(x)}>{x.title}</Link></h2>
            <p>{x.summary}</p>
            <Miniature study={x} results={results} today={today} />
            <p className={s.entryFoot}><span className={s.read} aria-hidden>Read the study</span><span>{statusOf(results[x.feature])}</span></p>
          </article>
        ))}
      </div>
    </>
  )
}
