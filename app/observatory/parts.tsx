import type { ReactNode } from 'react'
import s from './observatory.module.css'

export const INK = '#292923'
export const MUTED = '#686860'
export const FAINT = '#B0ADA6'
export const RULE = '#D8D5CC'
export const IVORY = '#F7F5EF'
/** Communities in the Musical Universe. Checked for colour-blind separation on ivory; at most four. */
export const COMMUNITY_COLORS = ['#99482F', '#195C8D', '#B99246', '#BC79A6']

export function day(d: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))
}
export const num = (n: number) => Math.round(n).toLocaleString('en-US')
export const pct = (p: number) => `${Math.round(p * 100)}%`
export const dayIndex = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000

/** A titled figure. On a narrow screen the drawing scrolls sideways instead of shrinking. */
export function Figure({ caption, note, minWidth, children }: { caption: string; note?: ReactNode; minWidth?: number; children: ReactNode }) {
  return (
    <figure className={s.figure}>
      <figcaption className={s.figcaption}><span className={s.label}>{caption}</span>{note && <span className={s.note} aria-live="polite">{note}</span>}</figcaption>
      <div className={s.scroll} tabIndex={minWidth ? 0 : undefined} role={minWidth ? 'group' : undefined} aria-label={minWidth ? caption : undefined}><div style={{ minWidth }}>{children}</div></div>
    </figure>
  )
}

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<readonly [T, string]>; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className={s.choice}>
      {options.map(([v, name]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{name}</button>)}
    </div>
  )
}

/** The figures behind a chart, for anyone who would rather read them. */
export function DataTable({ title, head, rows }: { title: string; head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <details className={s.table}>
      <summary>{title}</summary>
      <div className={s.scroll}>
        <table>
          <thead><tr>{head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  )
}
