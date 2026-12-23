import type { Metadata } from 'next'
import Link from 'next/link'
import { loadEvaluations } from '@/analytics/site/observatory/evaluations'
import { loadResult } from '@/analytics/site/observatory/store'
import { Masthead } from '@/app/components/Masthead'
import { ResearchNote } from './ResearchNote'
import { NOTES, STATUS } from './notes'
import { buildResults, statesResults } from './results'
import s from './methodology.module.css'

export const metadata: Metadata = {
  title: 'Methodology · Tay Music DB',
  description: 'The statistical methods and computational models behind Tay Music DB.',
}
// The results come from a ready-made file that is made again every week
export const revalidate = 3600

export default async function MethodologyPage() {
  const [evaluations, states] = await Promise.all([loadEvaluations(), loadResult('listening_states')])
  const results = { ...buildResults(evaluations), states: statesResults(states) }
  return (
    <div className="ed-wrap">
      <Masthead current="methodology" issue="RESEARCH & METHODOLOGY" />
      <main>
        <section className={s.opening}>
          <div>
            <h1>Methodology.</h1>
            <p className={s.subtitle}>The science behind the listening.</p>
            <p className={s.about}>An evolving collection of statistical methods and computational models designed to document, understand and predict personal music listening behavior.</p>
          </div>
          <nav aria-label="Research notes">
            <ol className={s.contents}>
              {NOTES.map((n, i) => <li key={n.id}><i>{i + 1}</i><a href={`#${n.id}`}>{n.title}</a><span>{STATUS[n.status].name}</span></li>)}
            </ol>
          </nav>
        </section>
        {NOTES.map((n, i) => <ResearchNote key={n.id} note={n} number={i + 1} results={results[n.id]} />)}
      </main>
      <footer className={s.foot}><Link href="/">Tay Music DB</Link></footer>
    </div>
  )
}
