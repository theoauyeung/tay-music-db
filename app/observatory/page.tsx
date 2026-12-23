import type { Metadata } from 'next'
import Link from 'next/link'
import { unstable_cache } from 'next/cache'
import { Masthead } from '@/app/components/Masthead'
import { localDate } from '@/analytics/site/calendar'
import { loadMeasures, requirements, validationRule } from '@/analytics/site/observatory/readiness'
import { loadResults } from '@/analytics/site/observatory/schemas'
import { createServerClient } from '@/data/database/server'
import { getTimezone } from '@/data/database/settings'
import { EmptyStudy } from './EmptyStudy'
import { StudySection } from './StudySection'
import { studyResult } from './StudyResult'
import { STUDIES } from './studies'
import s from './observatory.module.css'

export const metadata: Metadata = {
  title: 'The Observatory · Tay Music DB',
  description: 'An ongoing study of a changing musical identity.',
}
export const dynamic = 'force-dynamic'

// Counting reads the whole archive, years of imported history included, so once a day is enough. A failure is not cached.
const archive = unstable_cache(async () => {
  const timezone = await getTimezone()
  return { timezone, measures: await loadMeasures(createServerClient(), timezone) }
}, ['observatory-readiness'], { revalidate: 86400 })

export default async function ObservatoryPage() {
  const [data, results] = await Promise.all([
    archive().catch(err => { console.error('Observatory readiness failed', err); return null }),
    loadResults(),
  ])
  const today = localDate(new Date(), data?.timezone ?? 'America/Los_Angeles')
  return (
    <div className="ed-wrap">
      <Masthead current="observatory" issue="THE OBSERVATORY" />
      <main>
        <section className={s.opening}>
          <div>
            <h1>The Observatory</h1>
            <p className={s.subtitle}>An ongoing study of a changing musical identity.</p>
          </div>
          <div className={s.contents}>
            <p>Four studies of how listening changes, built on every play in this archive. {Object.keys(results).length === 0 && 'None has results yet. '}Each one opens when there is enough history to support it and its model has passed its test.</p>
            <ol>{STUDIES.map(x => <li key={x.anchor}><a href={`#${x.anchor}`}>{x.title}</a><span>{!results[x.feature] ? 'Collecting' : results[x.feature]!.validation.passed ? 'Published' : 'Draft · test not passed'}</span></li>)}</ol>
          </div>
        </section>
        {STUDIES.map((study, i) => (
          <StudySection key={study.anchor} study={study} number={i + 1}>
            {studyResult(study.feature, results)
              ?? <EmptyStudy study={study} rows={data && requirements(study.feature, data.measures)} rule={validationRule(study.feature)} today={today} />}
          </StudySection>
        ))}
      </main>
      <footer className={s.foot}>
        <p>The amounts needed are provisional, and an imported Spotify history counts towards them. Reaching them starts the testing of a model; it does not publish one.</p>
        <p><Link href="/observatory/preview" className={s.link}>Design preview with sample data</Link></p>
      </footer>
    </div>
  )
}
