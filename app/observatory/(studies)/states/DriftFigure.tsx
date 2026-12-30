'use client'

import type { ArchetypesResult } from '@/analytics/site/observatory/schemas'
import { pct } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { ROLE, THEME } from '@/app/research/theme'

/** Sessions that no mixture describes well, per quarter. Grey: the quarter helped to fit the model. */
export function DriftFigure({ quarters: q, until }: { quarters: ArchetypesResult['quarters']; until: string }) {
  if (!q.length) return null
  const top = Math.max(0.15, Math.ceil(Math.max(...q.flatMap(x => [x.unfit, x.limit])) * 20) / 20)
  const ticks = q.flatMap((x, i) => (i === 0 || x.quarter.slice(5, 7) === '01' ? [i] : []))
  return (
    <Plot title="Sessions the archetypes do not describe" height={220}
      summary={`Share of sessions that do not fit, by quarter: ${q.map(x => `${x.quarter.slice(0, 7)} ${pct(x.unfit)}, alarm at ${pct(x.limit)}`).join('; ')}.`}
      legend={[{ name: 'Used to fit the model', color: ROLE.reference, mark: 'dot' }, { name: 'Seen afterwards', color: ROLE.observed, mark: 'dot' }, { name: 'Alarm', color: ROLE.model, mark: 'dashed' }]}
      x={{ domain: [-0.5, q.length - 0.5], ticks, label: '', format: i => q[i].quarter.slice(0, 4) }}
      y={{ domain: [0, top], ticks: [0, 0.05, 0.1, 0.15, 0.2, 0.3].filter(v => v <= top), label: 'Share of sessions in a quarter', format: pct }}>
      {({ x, y }) => (
        <>
          <polyline points={q.map((v, i) => `${x(i)},${y(v.limit)}`).join(' ')} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.baseline} strokeDasharray="5 4" />
          {q.map((v, i) => { const w = Math.min(28, (x(1) - x(0)) * 0.6); return <rect key={v.quarter} x={x(i) - w / 2} y={y(v.unfit)} width={w} height={y(0) - y(v.unfit)} fill={v.quarter <= until ? ROLE.reference : ROLE.observed} /> })}
        </>
      )}
    </Plot>
  )
}
