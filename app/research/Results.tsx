import type { ReactNode } from 'react'
import s from './research.module.css'

/** What a research note publishes once its model has been evaluated. Real figures only: see CLAUDE.md. */
export interface ResearchResults {
  /** The main validation chart, drawn in <Plot> or exported with analytics/plots/theme.py. */
  figure: ReactNode
  /** Two or three. */
  metrics: Array<{ label: string; value: string; note?: string }>
  /** The model beside the simple guesses it has to beat. */
  comparison?: { measure: string; columns: string[]; rows: Array<{ name: string; values: string[]; model?: boolean }> }
  interpretation: string
  /** What it was tested on, e.g. "Every finished month", "April 2024 to November 2026". */
  evaluation: { data: string; period: string }
  model: { version: string; updated: string }
}

export function Results({ results: r }: { results?: ResearchResults }) {
  if (!r) return <p className={s.forthcoming}>Results forthcoming.</p>
  return (
    <div className={s.results}>
      <dl className={s.metrics}>
        {r.metrics.map(m => <div key={m.label}><dt>{m.label}</dt><dd>{m.value}{m.note && <small>{m.note}</small>}</dd></div>)}
      </dl>
      {r.figure}
      {r.comparison && (
        <div className={s.scroll}>
          <table className={s.table}>
            <caption>{r.comparison.measure}</caption>
            <thead><tr><th scope="col">Method</th>{r.comparison.columns.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{r.comparison.rows.map(x => <tr key={x.name} data-model={x.model}><th scope="row">{x.name}</th>{x.values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <p className={s.reading}>{r.interpretation}</p>
      <p className={s.source}>Tested on: {r.evaluation.data}, {r.evaluation.period}. Model version {r.model.version}, updated {r.model.updated}.</p>
    </div>
  )
}
