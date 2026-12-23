'use client'

import type { Evaluations } from '@/analytics/site/observatory/evaluations'
import { Plot, type LegendItem } from '@/app/research/Plot'
import { BACKGROUND, CATEGORICAL, INK, MUTED, ROLE, SEQUENTIAL, THEME } from '@/app/research/theme'

const path = (points: Array<[number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
const pct = (v: number) => `${Math.round(v * 100)}%`
const steps = (top: number, by: number) => Array.from({ length: Math.round(top / by) + 1 }, (_, i) => i * by)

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

/** The colour of an amount from 0 to 1, between the steps of the theme's scale. */
function shade(v: number): string {
  const at = Math.min(Math.max(v, 0), 1) * (SEQUENTIAL.length - 1), i = Math.min(Math.floor(at), SEQUENTIAL.length - 2)
  const part = (hex: string, k: number) => parseInt(hex.slice(1 + 2 * k, 3 + 2 * k), 16)
  return `rgb(${[0, 1, 2].map(k => Math.round(part(SEQUENTIAL[i], k) + (part(SEQUENTIAL[i + 1], k) - part(SEQUENTIAL[i], k)) * (at - i))).join(' ')})`
}

/** Chances of moving between states. Outlined: staying put. */
export function TransitionFigure({ names, transitions }: { names: string[]; transitions: number[][] }) {
  const n = names.length, TOP = 48, KEY = 56
  const side = (width: number) => (width < 520 ? 78 : 130)
  const row = (width: number) => Math.min((width - side(width)) / n, 104)
  return (
    <Plot kicker="Figure 6 / Hidden Markov model" title="What kind of week comes next?" bare height={w => TOP + n * row(w) + KEY}
      summary={names.map((a, i) => `After a week of ${a}: ${names.map((b, j) => `${b} ${pct(transitions[i][j])}`).join(', ')}`).join('. ') + '.'}
      x={{ domain: [0, 1], ticks: [], label: '' }} y={{ domain: [0, 1], ticks: [], label: 'Estimated chance of each state in the week after. Read across; each row adds up to 100%.' }}>
      {({ width }) => {
        const left = side(width), cell = (width - left) / n, h = row(width), narrow = width < 520
        const text = { fontSize: THEME.size.label, fill: INK }, key = Math.min(200, width - left - 100), from = left + (width - left - key) / 2, bottom = TOP + n * h + 34
        return (
          <>
            <text x={left + (width - left) / 2} y={14} textAnchor="middle" {...text} fill={MUTED}>Next week</text>
            <text x={0} y={TOP - 12} {...text} fill={MUTED}>This week</text>
            {names.map((b, j) => <text key={b} x={left + (j + 0.5) * cell} y={TOP - 12} textAnchor="middle" {...text}>{b}</text>)}
            {names.map((a, i) => (
              <g key={a}>
                <text x={left - 10} y={TOP + (i + 0.5) * h + 4} textAnchor="end" {...text}>{a}</text>
                {transitions[i].map((p, j) => (
                  <g key={j}>
                    <rect x={left + j * cell + 1.5} y={TOP + i * h + 1.5} width={cell - 3} height={h - 3} fill={shade(p)} stroke={i === j ? INK : 'none'} strokeWidth={THEME.line.baseline} />
                    <text x={left + (j + 0.5) * cell} y={TOP + (i + 0.5) * h + (narrow ? 6 : 9)} textAnchor="middle" fontFamily="var(--serif)" fontSize={narrow ? 18 : 26} fill={p >= 0.65 ? BACKGROUND : INK}>{pct(p)}</text>
                  </g>
                ))}
              </g>
            ))}
            {Array.from({ length: 10 }, (_, i) => <rect key={i} x={from + i * key / 10} y={bottom - 10} width={key / 10 + 0.5} height={10} fill={shade((i + 0.5) / 10)} />)}
            <text x={from - 8} y={bottom} textAnchor="end" {...text} fill={MUTED}>0%</text>
            <text x={from + key + 8} y={bottom} {...text} fill={MUTED}>100%</text>
          </>
        )
      }}
    </Plot>
  )
}
