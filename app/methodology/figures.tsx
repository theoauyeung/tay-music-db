'use client'

import type { Evaluations } from '@/analytics/site/observatory/evaluations'
import { Plot, type LegendItem } from '@/app/research/Plot'
import { CATEGORICAL, MUTED, ROLE, THEME } from '@/app/research/theme'

const path = (points: Array<[number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
const pct = (v: number) => `${Math.round(v * 100)}%`
const steps = (top: number, by: number) => Array.from({ length: Math.round(top / by) + 1 }, (_, i) => i * by)

export function ShiftFigure({ points }: { points: Evaluations['eras']['points'] }) {
  const time = (d: string) => Number(d.slice(0, 4)) + (Number(d.slice(5, 7)) - 1) / 12
  const x = points.map(p => time(p.date)), top = Math.ceil(Math.max(...points.flatMap(p => [p.d60, p.d90, p.d120])) * 10) / 10
  const halves = steps(8, 0.5).map(h => Math.ceil(x[0] * 2) / 2 + h).filter(v => v <= x[x.length - 1])
  const LINES = [['d60', '60-day windows', CATEGORICAL[1]], ['d120', '120-day windows', CATEGORICAL[2]], ['d90', '90-day windows', ROLE.observed]] as const
  const peak = points.reduce((a, b) => (b.d90 > a.d90 ? b : a))
  return (
    <Plot kicker="Figure 2 / Sensitivity analysis" title="Are musical shifts consistent across time windows?"
      summary={`Three lines, one per window length, over ${points.length} months. The 90-day line is highest at ${peak.d90.toFixed(2)} in ${peak.date.slice(0, 7)}.`}
      x={{ domain: [x[0], x[x.length - 1]], ticks: halves, label: 'Date between the two windows', format: v => `${v % 1 ? 'Jul' : 'Jan'} ${Math.floor(v)}` }}
      y={{ domain: [0, top], ticks: steps(top, 0.1), label: 'Jensen–Shannon divergence (0: same artists, 1: none in common)', format: v => v.toFixed(1) }}
      legend={[LINES[2], LINES[0], LINES[1]].map(([, name, color]) => ({ name, color }))}>
      {s => LINES.map(([key, name, color]) => (
        <path key={key} d={path(points.map((p, i) => [s.x(x[i]), s.y(p[key])]))} fill="none" stroke={color} strokeWidth={THEME.line.data} strokeLinejoin="round"><title>{name}</title></path>
      ))}
    </Plot>
  )
}

export function DeclineFigure({ weeks, seen }: { weeks: Evaluations['obsession']['weeks']; seen: number }) {
  const last = weeks[weeks.length - 1].day, cut = (weeks[seen - 1].day + weeks[seen].day) / 2, hidden = weeks.slice(seen)
  const legend: LegendItem[] = [
    { name: 'Observed, average', color: ROLE.observed, mark: 'dot' }, { name: 'Observed, each obsession', color: ROLE.reference, mark: 'dot' },
    { name: 'Predicted fade', color: ROLE.model, mark: 'dashed' }, { name: '80% range for one obsession', color: ROLE.model, mark: 'band' },
  ]
  return (
    <Plot kicker="Figure 3 / Temporal model validation" title="Can we predict the decline of a musical obsession?"
      summary={`Weekly plays as a share of the peak week. The model sees ${seen} weeks. ${hidden.map(w => `Day ${w.day}: observed ${pct(w.observed)}, predicted ${pct(w.predicted)}`).join('. ')}.`}
      x={{ domain: [-2, last + 2], ticks: weeks.map(w => w.day), label: 'Days since the peak week' }}
      y={{ domain: [0, 1.1], ticks: steps(1, 0.25), label: 'Plays per week, as a share of the peak', format: pct }} legend={legend}>
      {s => (
        <>
          <path d={`${path(hidden.map(w => [s.x(w.day), s.y(w.high!)]))}${path([...hidden].reverse().map(w => [s.x(w.day), s.y(w.low!)])).replace('M', 'L')}Z`} fill={ROLE.model} fillOpacity={THEME.bandOpacity} />
          {weeks.slice(1).map(w => w.each.filter(v => v <= 1.1).map((v, i) => <circle key={`${w.day}-${i}`} cx={s.x(w.day)} cy={s.y(v)} r={2} fill={ROLE.reference} fillOpacity={0.35} />))}
          <line x1={s.x(cut)} x2={s.x(cut)} y1={s.y(1.1)} y2={s.y(0)} stroke={MUTED} strokeWidth={THEME.line.axis} strokeDasharray="3 4" />
          <text x={s.x(cut) - 8} y={s.y(1.04)} textAnchor="end" fontSize={THEME.size.label} fill={MUTED}>Seen</text>
          <text x={s.x(cut) + 8} y={s.y(1.04)} fontSize={THEME.size.label} fill={MUTED}>Held out</text>
          <path d={path(weeks.map(w => [s.x(w.day), s.y(w.predicted)]))} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
          {weeks.map(w => <circle key={w.day} cx={s.x(w.day)} cy={s.y(w.observed)} r={THEME.marker / 2 + 0.5} fill={ROLE.observed} stroke={THEME.background} strokeWidth={1.5}><title>{`Day ${w.day}: ${pct(w.observed)} observed, ${pct(w.predicted)} predicted`}</title></circle>)}
        </>
      )}
    </Plot>
  )
}

export function BacktestFigure({ months }: { months: Evaluations['forecast']['months'] }) {
  const LINES = [['daily_average', 'Daily average', ROLE.baseline, '5 4'], ['seasonal', 'Same weeks last year', CATEGORICAL[1], '2 4'], ['model', 'Forecast model', ROLE.model, undefined]] as const
  const top = Math.ceil(Math.max(...months.flatMap(m => [m.model, m.daily_average, m.seasonal])) * 20) / 20
  const name = (m: number) => new Date(Date.UTC(2024, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).slice(0, 3)
  return (
    <Plot kicker="Figure 5 / Historical backtesting" title="How early can we accurately predict Wrapped?"
      summary={`Error in the year’s total by forecast month. ${months.map(m => `${name(m.month)}: model ${pct(m.model)}, daily average ${pct(m.daily_average)}, last year ${pct(m.seasonal)}`).join('. ')}.`}
      x={{ domain: [months[0].month, months[months.length - 1].month], ticks: months.map(m => m.month), label: 'Forecast made on the first of', format: name }}
      y={{ domain: [0, top], ticks: steps(top, top > 0.2 ? 0.1 : 0.05), label: 'Error in the year’s total', format: pct }}
      legend={[LINES[2], LINES[0], LINES[1]].map(([key, label, color]) => ({ name: label, color, mark: key === 'model' ? 'line' : key === 'seasonal' ? 'dotted' : 'dashed' }))}>
      {s => LINES.map(([key, label, color, dash]) => (
        <g key={key}>
          <path d={path(months.map(m => [s.x(m.month), s.y(m[key])]))} fill="none" stroke={color} strokeWidth={key === 'model' ? THEME.line.data : THEME.line.baseline} strokeDasharray={dash} />
          {months.map(m => <circle key={m.month} cx={s.x(m.month)} cy={s.y(m[key])} r={THEME.marker / 2} fill={color} stroke={THEME.background} strokeWidth={1}><title>{`${label}, ${name(m.month)}: ${(m[key] * 100).toFixed(1)}%`}</title></circle>)}
        </g>
      ))}
    </Plot>
  )
}
