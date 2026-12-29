import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { localDate } from '@/analytics/site/calendar'
import { loadEvaluations } from '@/analytics/site/observatory/evaluations'
import { requirements, validationRule } from '@/analytics/site/observatory/readiness'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { NOTES } from '@/app/methodology/notes'
import { buildResults, statesResults } from '@/app/methodology/results'
import { Results } from '@/app/research/Results'
import { EmptyStudy } from './EmptyStudy'
import { DataTable, day } from './parts'
import { loadArchive } from './readiness'
import { numberOf, pathOf, STUDIES, type Study } from './studies'
import s from './observatory.module.css'

export const studyMetadata = (study: Study): Metadata => ({ title: `${study.title} · The Observatory`, description: study.summary })

/**
 * What the four study pages share: title and question at the top, method and tests at the end.
 * Everything between is `children`, laid out as the study needs. Without a result it says what is still missing.
 */
export async function StudyPage({ study, envelope: e, children }: { study: Study; envelope: Envelope | null; children?: ReactNode }) {
  const note = NOTES.find(n => n.id === study.anchor)!
  const next = STUDIES[(STUDIES.indexOf(study) + 1) % STUDIES.length]
  return (
    <article className={s.article}>
      <header className={s.title}>
        <p className={s.label}>{numberOf(study)} / {study.field.toUpperCase()}</p>
        <h1>{study.title}</h1>
        <p className={s.question}>{note.question}</p>
        <p className={s.meta}>
          <span>{statusOf(e)}</span>
          <a href="#method" className={s.link}>Methodology and validation</a>
        </p>
      </header>
      <section aria-labelledby="results">
        <h2 id="results" className={s.sr}>{e ? 'Results' : 'Still collecting'}</h2>
        {e ? children : <Collecting study={study} />}
      </section>
      <Method study={study} envelope={e} />
      <nav className={s.next} aria-label="Next study"><span className={s.label}>NEXT STUDY</span><Link href={pathOf(next)}><strong>{next.title}</strong></Link></nav>
    </article>
  )
}

export function statusOf(e: Envelope | null | undefined) {
  return !e ? 'Collecting' : e.validation.passed ? `Data to ${day(e.data_end, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Draft · test not passed'
}

async function Collecting({ study }: { study: Study }) {
  const data = await loadArchive()
  return <EmptyStudy study={study} rows={data && requirements(study.feature, data.measures)} rule={validationRule(study.feature)} today={localDate(new Date(), data?.timezone ?? 'America/Los_Angeles')} />
}

/** From the research note and the stored evaluation: the methodology page says the same, with the formulas. */
async function Method({ study, envelope: e }: { study: Study; envelope: Envelope | null }) {
  const note = NOTES.find(n => n.id === study.anchor)!
  const states = study.feature === 'listening_states' ? statesResults(e as Envelope<'listening_states'> | null) : undefined
  // Its figure is the table of what follows what, which the page has already shown
  const results = study.feature === 'listening_states' ? states && { ...states, figure: null } : buildResults(await loadEvaluations())[study.anchor]
  const checks = e?.validation.checks ?? []
  const figure = (v: number) => String(Math.round(v * 100) / 100)
  return (
    <section id="method" className={s.method} aria-labelledby="method-title">
      <h2 id="method-title">Methodology and validation</h2>
      <Row title="Model type"><p>{note.type}</p></Row>
      <Row title="Method"><p>{note.method[0]}</p><p style={{ marginTop: 12 }}><Link href={`/methodology#${study.anchor}`} className={s.link}>The full research note, with formulas</Link></p></Row>
      <Row title="How it is tested">
        <p>{note.validation}</p>
        {checks.length > 0 && <DataTable title="The tests behind this result" head={['Test', 'Measured', 'Required', '']} rows={checks.map(c => [c.name, figure(c.value), figure(c.required), c.passed ? 'Passed' : 'Not passed'])} />}
      </Row>
      {results && <Row title="Results"><Results results={results} /></Row>}
      <Row title="Limitations"><p>{note.limitations}</p></Row>
    </section>
  )
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return <div className={s.methodRow}><h3>{title}</h3><div>{children}</div></div>
}

/** The headline figures of a study, read from its result. */
export function Findings({ items }: { items: Array<{ label: string; value: string; note: string }> }) {
  return <dl className={s.findings} aria-label="Headline findings">{items.map(x => <div key={x.label}><dt>{x.label}</dt><dd>{x.value}</dd><dd className={s.range}>{x.note}</dd></div>)}</dl>
}
