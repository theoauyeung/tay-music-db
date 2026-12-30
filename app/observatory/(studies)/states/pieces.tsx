import type { ReactNode } from 'react'
import type { Archetype, Period } from '@/analytics/site/observatory/schemas'
import { Choice, pct } from '@/app/observatory/parts'
import { ARCHETYPE } from '@/app/research/theme'
import s from './states.module.css'

export const colorOf = (a: Archetype) => ARCHETYPE[a.archetype_id]
export const yearsOf = (periods: Period[]) => periods.filter(p => p.id !== 'all')

export function Section({ number, title, lead, aside, children }: { number: number; title: string; lead: ReactNode; aside?: ReactNode; children: ReactNode }) {
  const id = `part-${number}`
  return (
    <section className={s.section} aria-labelledby={id}>
      <header className={s.head}>
        <div><h2 id={id}>{title}</h2>{aside}</div>
        <p>{lead}</p>
      </header>
      {children}
    </section>
  )
}

export function YearChoice({ periods, value, onChange }: { periods: Period[]; value: string; onChange: (id: string) => void }) {
  return <Choice label="Year" value={value} onChange={onChange} options={[...yearsOf(periods).map(p => [p.id, p.id] as const), ['all', 'All time'] as const]} />
}

export function Legend({ archetypes }: { archetypes: Archetype[] }) {
  return <ul className={s.legend}>{archetypes.map(a => <li key={a.archetype_id}><i style={{ background: colorOf(a) }} />{a.label}</li>)}</ul>
}

/** One bar of 100%. The gaps keep neighbours apart for anyone who cannot tell the colours. */
export function Stack({ archetypes, shares, height = 10, labels }: { archetypes: Archetype[]; shares: number[]; height?: number; labels?: boolean }) {
  return (
    <div className={s.stack} style={{ height }} role="img" aria-label={archetypes.map((a, j) => `${a.label} ${pct(shares[j])}`).join(', ')}>
      {archetypes.map((a, j) => shares[j] >= 0.005 && <span key={a.archetype_id} style={{ flexGrow: shares[j], background: colorOf(a) }}>{labels && shares[j] >= 0.06 && pct(shares[j])}</span>)}
    </div>
  )
}

/** Average weights as a ring. */
export function Donut({ archetypes, shares, children }: { archetypes: Archetype[]; shares: number[]; children: ReactNode }) {
  const R = 78, around = 2 * Math.PI * R, sum = shares.reduce((a, b) => a + b, 0) || 1
  const from = (j: number) => shares.slice(0, j).reduce((a, b) => a + b, 0) / sum
  return (
    <div className={s.donut}>
      <svg viewBox="0 0 200 200" role="img" aria-label={`Average weights: ${archetypes.map((a, j) => `${a.label} ${pct(shares[j])}`).join(', ')}`}>
        {archetypes.map((a, j) => {
          const part = shares[j] / sum * around
          return part > 0 && <circle key={a.archetype_id} cx={100} cy={100} r={R} fill="none" stroke={colorOf(a)} strokeWidth={26} strokeDasharray={`${Math.max(0.5, part - 2.5)} ${around}`} transform={`rotate(${from(j) * 360 - 90} 100 100)`} />
        })}
      </svg>
      <div>{children}</div>
    </div>
  )
}
