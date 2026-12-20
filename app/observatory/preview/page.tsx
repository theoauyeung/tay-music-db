import type { Metadata } from 'next'
import Link from 'next/link'
import { Masthead } from '@/app/components/Masthead'
import { StudySection } from '../StudySection'
import { studyResult } from '../StudyResult'
import { STUDIES } from '../studies'
import s from '../observatory.module.css'
import { SAMPLE } from './sample'

export const metadata: Metadata = { title: 'Design preview · The Observatory', robots: { index: false } }

// The masthead changes when the yearly edition opens, so the page cannot be fixed at build time.
export const revalidate = 3600

export default function ObservatoryPreview() {
  return (
    <>
      <div className={s.banner} role="note">
        <div><strong>Design preview.</strong> Every artist, song and number on this page is invented. <Link href="/observatory" className={s.link}>Back to the real Observatory</Link></div>
      </div>
      <div className="ed-wrap">
        <Masthead current="observatory" issue="DESIGN PREVIEW · SAMPLE DATA" />
        <main>
          <section className={s.opening}>
            <div>
              <h1>The Observatory</h1>
              <p className={s.subtitle}>An ongoing study of a changing musical identity.</p>
            </div>
            <div className={s.contents}>
              <p>How each study will look once it has results, set in an imaginary September 2030.</p>
              <ol>{STUDIES.map(x => <li key={x.anchor}><a href={`#${x.anchor}`}>{x.title}</a><span>Sample</span></li>)}</ol>
            </div>
          </section>
          {STUDIES.map((study, i) => <StudySection key={study.anchor} study={study} number={i + 1} sample>{studyResult(study.feature, SAMPLE)}</StudySection>)}
        </main>
      </div>
    </>
  )
}
