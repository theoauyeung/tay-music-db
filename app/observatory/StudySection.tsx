import type { ReactNode } from 'react'
import type { Study } from './studies'
import s from './observatory.module.css'

/** Heading shared by the live page and the preview, so both show the same section. */
export function StudySection({ study, number, sample, children }: { study: Study; number: number; sample?: boolean; children: ReactNode }) {
  return (
    <section id={study.anchor} className={s.study} aria-labelledby={`${study.anchor}-title`}>
      <header className={s.studyHead}>
        <span className={s.label}>STUDY {number}{sample && ' · SAMPLE DATA'}</span>
        <h2 id={`${study.anchor}-title`}>{study.title}</h2>
        <p>{study.question}</p>
      </header>
      {children}
    </section>
  )
}
