'use client'

import type { ArchetypesResult } from '@/analytics/site/observatory/schemas'
import { DataTable, num, pct } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { THEME } from '@/app/research/theme'
import { colorOf, Legend, Stack, yearsOf } from './pieces'
import { signed } from './words'
import s from './states.module.css'

const quarterName = (q: string) => `Q${(Number(q.slice(5, 7)) + 2) / 3} ${q.slice(0, 4)}`

export function Evolution({ result: r }: { result: ArchetypesResult }) {
  const years = yearsOf(r.periods)
  const partial = years.filter(p => p.partial).map(p => p.id)
  return (
    <>
      <h3 className={s.sub}>Year by year</h3>
      <Legend archetypes={r.archetypes} />
      <ul className={s.annual}>
        {years.map(p => <li key={p.id}><strong>{p.id}</strong><Stack archetypes={r.archetypes} shares={p.shares.map(x => x.share)} height={38} labels /><small>{num(p.sessions)} sessions</small></li>)}
      </ul>
      {partial.length > 0 && <p className={s.small}>Average weights in a session. Not covered in full: {partial.join(', ')}.</p>}
      <DataTable title="The figures by year" head={['Year', 'Sessions', ...r.archetypes.map(a => a.label)]} rows={years.map(p => [p.id, num(p.sessions), ...p.shares.map(x => `${(x.share * 100).toFixed(1)}% (${pct(x.low)} to ${pct(x.high)})`)])} />

      {r.quarters.length > 1 && <div className={s.gap}><Quarters result={r} /></div>}

      {r.changes.length > 0 && (
        <div className={s.changes}>
          {r.changes.map(c => (
            <div key={c.after}>
              <h4>{c.before} to {c.after}</h4>
              <dl>
                {r.archetypes.map((a, j) => {
                  const x = c.shares[j], clear = x.low > 0 || x.high < 0
                  return <div key={a.archetype_id} data-clear={clear}><dt><i style={{ background: colorOf(a) }} />{a.label}</dt><dd>{signed(x.share * 100, 1)}</dd><dd>{signed(x.low * 100)} to {signed(x.high * 100)}{!clear && ', could be chance'}</dd></div>
                })}
              </dl>
            </div>
          ))}
          <p className={s.small}>Change in average weight, in percentage points, with its 95% range.</p>
        </div>
      )}

    </>
  )
}

function Quarters({ result: r }: { result: ArchetypesResult }) {
  const q = r.quarters, top = Math.ceil(Math.max(...q.flatMap(x => x.shares)) * 10) / 10
  const january = q.flatMap((x, i) => (i === 0 || x.quarter.slice(5, 7) === '01' ? [i] : []))
  return (
    <>
      <Plot title="The average session, quarter by quarter" height={280} legend={r.archetypes.map(a => ({ name: a.label, color: colorOf(a) }))}
        summary={`Average weight of each archetype per quarter. ${q.map(x => `${quarterName(x.quarter)}: ${r.archetypes.map((a, j) => `${a.label} ${pct(x.shares[j])}`).join(', ')}`).join('. ')}.`}
        x={{ domain: [-0.3, q.length - 0.7], ticks: january, label: '', format: i => q[i].quarter.slice(0, 4) }}
        y={{ domain: [0, top], ticks: [0, 0.2, 0.4, 0.6, 0.8].filter(v => v <= top), label: 'Average weight in a session', format: pct }}>
        {({ x, y }) => r.archetypes.map((a, j) => (
          <g key={a.archetype_id}>
            <polyline points={q.map((v, i) => `${x(i)},${y(v.shares[j])}`).join(' ')} fill="none" stroke={colorOf(a)} strokeWidth={THEME.line.data} />
            {q.map((v, i) => <circle key={v.quarter} cx={x(i)} cy={y(v.shares[j])} r={THEME.marker / 2} fill={colorOf(a)}><title>{`${a.label}, ${quarterName(v.quarter)}: ${pct(v.shares[j])} (${v.sessions} sessions)`}</title></circle>)}
          </g>
        ))}
      </Plot>
      <DataTable title="The figures by quarter" head={['Quarter', 'Sessions', ...r.archetypes.map(a => a.label)]} rows={q.map(x => [quarterName(x.quarter), x.sessions, ...x.shares.map(pct)])} />
    </>
  )
}
