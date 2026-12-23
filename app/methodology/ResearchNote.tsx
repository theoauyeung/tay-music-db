import { Fragment, type ReactNode } from 'react'
import Link from 'next/link'
import { Results, type ResearchResults } from '@/app/research/Results'
import { Formula } from './Formula'
import { STATUS, WITHOUT_RESULTS, type Note } from './notes'
import s from './methodology.module.css'

/** One study in the shared format, so that every note reads in the same order. */
export function ResearchNote({ note: n, number, results }: { note: Note; number: number; results?: ResearchResults }) {
  const status = STATUS[n.status]
  return (
    <section id={n.id} className={s.note} aria-labelledby={`${n.id}-title`}>
      <header className={s.head}>
        <p className={s.label}>RESEARCH NOTE {number} · {status.name.toUpperCase()}</p>
        <h2 id={`${n.id}-title`}>{n.title}</h2>
        <p className={s.question}>{n.question}</p>
        {n.status !== 'live' && <p className={s.status}>{status.meaning}</p>}
      </header>

      <Row title="Model type"><p>{n.type}</p></Row>
      <Row title={n.status === 'proposed' ? 'Proposed methodology' : 'Methodology'}>
        {n.method.map(p => <p key={p}>{p}</p>)}
        {n.steps && <ol className={s.steps} aria-label="The method, step by step">{n.steps.map(x => <li key={x}>{x}</li>)}</ol>}
      </Row>
      <Row title="Mathematical formulation">
        {n.equations.map(e => (
          <div key={e.tex} className={s.equation}>
            {/* Long formulas scroll sideways on a phone, so they need to be reachable by keyboard */}
            <div className={s.formula} tabIndex={0} role="group" aria-label="Formula"><Formula tex={e.tex} block /></div>
            <p>{e.meaning}</p>
            <dl>{e.where.map(([symbol, text]) => <Fragment key={symbol}><dt><Formula tex={symbol} /></dt><dd>{text}</dd></Fragment>)}</dl>
          </div>
        ))}
      </Row>
      <Row title="Validation framework"><p>{n.validation}</p></Row>
      {/* Data & Measurement prepares the record and is not a model, so it has none */}
      {!WITHOUT_RESULTS.includes(n.id) && <Row title="Results"><Results results={results} /></Row>}
      <Row title="Limitations"><p>{n.limitations}</p></Row>
      <p className={s.back}><Link href={n.feature.href}>See {n.feature.name}</Link></p>
    </section>
  )
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return <div className={s.row}><h3>{title}</h3><div>{children}</div></div>
}
