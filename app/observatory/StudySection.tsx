import type { ReactNode } from 'react'
import Link from 'next/link'
import { NOTES } from '@/app/methodology/notes'
import { numberOf, type Study } from './studies'
import s from './observatory.module.css'

/** A study on the preview page, where all four follow each other. */
export function StudySection({ study, children }: { study: Study; children: ReactNode }) {
  return (
    <section id={study.anchor} className={s.study} aria-labelledby={`${study.anchor}-title`}>
      <header className={s.studyHead}>
        <span className={s.label}>{numberOf(study)} / {study.field.toUpperCase()} · SAMPLE DATA</span>
        <h2 id={`${study.anchor}-title`}>{study.title}</h2>
        <p>{NOTES.find(n => n.id === study.anchor)?.question}</p>
        {/* The research notes use the same anchors */}
        <Link href={`/methodology#${study.anchor}`} className={s.how} aria-label={`How it works: ${study.title}`}>How it works</Link>
      </header>
      {children}
    </section>
  )
}
