'use client'

import type { Evaluations } from '@/analytics/site/observatory/evaluations'
import { familyName } from '@/analytics/site/eras/taxonomy'
import { Plot, type LegendItem } from '@/app/research/Plot'
import { CATEGORICAL, MUTED, ROLE, THEME } from '@/app/research/theme'

const path = (points: Array<[number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
const pct = (v: number) => `${Math.round(v * 100)}%`
const steps = (top: number, by: number) => Array.from({ length: Math.round(top / by) + 1 }, (_, i) => i * by)

/** An ellipse around points, tilted along their longest direction. Only a guide for the eye. */
function around(points: Array<[number, number]>, margin: number) {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
  const mx = mean(points.map(p => p[0])), my = mean(points.map(p => p[1]))
  const sxx = mean(points.map(p => (p[0] - mx) ** 2)), syy = mean(points.map(p => (p[1] - my) ** 2)), sxy = mean(points.map(p => (p[0] - mx) * (p[1] - my)))
  const angle = Math.atan2(2 * sxy, sxx - syy) / 2, cos = Math.cos(angle), sin = Math.sin(angle)
  const along = points.map(p => p[0] * cos + p[1] * sin), across = points.map(p => p[1] * cos - p[0] * sin)
  const half = (v: number[]) => (Math.max(...v) - Math.min(...v)) / 2, centre = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2
  const [u, v] = [centre(along), centre(across)], a = half(along) + margin, b = Math.max(half(across) + margin, a * 0.45)
  // Never thinner than about half its length, and grown until every point is inside
  const grow = Math.max(1, ...points.map((_, i) => Math.hypot((along[i] - u) / (a - margin / 2), (across[i] - v) / (b - margin / 2))))
  const rx = a * grow, ry = b * grow, cx = u * cos - v * sin, cy = u * sin + v * cos, tall = Math.hypot(rx * sin, ry * cos)
  const lean = (rx ** 2 - ry ** 2) * sin * cos / tall  // how far its top and bottom are from the middle
  // Rounded, as the server and the browser can differ in the last digit
  const r = (n: number) => Math.round(n * 100) / 100
  return { cx: r(cx), cy: r(cy), rx: r(rx), ry: r(ry), tilt: r(angle * 180 / Math.PI), top: [r(cx - lean), r(cy - tall)], bottom: [r(cx + lean), r(cy + tall)] }
}

/** Quarters by their mix of genres. One unit is as long across as it is up, so distances can be compared. */
export function JourneyFigure({ journey: { quarters, years, axes } }: { journey: NonNullable<Evaluations['journey']> }) {
  const color = (id: string) => CATEGORICAL[years.findIndex(y => id.startsWith(String(y.year))) % CATEGORICAL.length]
  const xs = quarters.map(q => q.x), ys = quarters.map(q => q.y)
  const span = (v: number[]) => Math.max(...v) - Math.min(...v), middle = (v: number[]) => (Math.max(...v) + Math.min(...v)) / 2
  const axis = (n: 0 | 1) => `Principal component ${n + 1}, ${pct(axes[n].explained)} of the differences: from ${familyName(axes[n].low)} to ${familyName(axes[n].high)}`
  const first = quarters[0], last = quarters[quarters.length - 1]
  return (
    <Plot kicker="Figure 2 / Dimensionality reduction" title="The journey of a musical identity" height={w => (w < 520 ? 360 : 480)} bare
      summary={`${quarters.length} quarters as points, joined in order from ${first.id} to ${last.id}. ${years.map(y => `${y.year} stands out for ${familyName(y.genre)}`).join('. ')}.`}
      x={{ domain: [0, 1], ticks: [], label: axis(0) }} y={{ domain: [0, 1], ticks: [], label: axis(1) }}
      legend={years.map((y, i) => ({ name: String(y.year), color: CATEGORICAL[i % CATEGORICAL.length], mark: 'dot' }))}>
      {({ width, height }) => {
        const narrow = width < 520, pad = narrow ? 34 : 64
        const unit = Math.min((width - 2 * pad) / span(xs), (height - (narrow ? 130 : 150)) / span(ys))
        const px = (v: number) => width / 2 + (v - middle(xs)) * unit, py = (v: number) => height / 2 - (v - middle(ys)) * unit
        const r = narrow ? 5 : 7
        const areas = years.map(y => {
          const mine = quarters.filter(q => q.id.startsWith(String(y.year)))
          return { ...y, n: mine.length, ...around(mine.map(q => [px(q.x), py(q.y)]), r * 2.5) }
        }).filter(a => a.n > 1)
        // Each name goes on the first free side of its point
        const taken = quarters.map(q => ({ x: px(q.x), y: py(q.y), w: r + 2, h: r + 2 }))
        const free = (b: { x: number; y: number; w: number; h: number }) => b.x - b.w > 0 && b.x + b.w < width && b.y - b.h > 0 && b.y + b.h < height && taken.every(t => Math.abs(t.x - b.x) >= t.w + b.w || Math.abs(t.y - b.y) >= t.h + b.h)
        const place = (spots: Array<[number, number]>, w: number, h: number) => {
          const boxes = spots.map(([x, y]) => ({ x: Math.min(Math.max(x, w + 1), width - w - 1), y, w, h })), b = boxes.find(free) ?? boxes[0]
          taken.push(b)
          return b
        }
        const size = narrow ? 16 : 20
        const names = areas.map(a => ({ ...a, at: place([0.7, 1.9].flatMap(gap => {
          const above = [a.top[0], a.top[1] - size * gap], below = [a.bottom[0], a.bottom[1] + size * gap]
          return [above, below].flatMap(([x, y]) => [0, -40, 40].map((d): [number, number] => [x + d, y]))
        }).filter(([x, y]) => !areas.some(o => o !== a && Math.abs(x - o.cx) < o.rx && y > o.top[1] && y < o.bottom[1])), familyName(a.genre).length * size * 0.25, size * 0.6) }))
        const labels = quarters.map(q => {
          const x = px(q.x), y = py(q.y), d = r + 13
          return { q, at: place([[x + d, y], [x - d, y], [x, y - d], [x, y + d], [x + d * 0.8, y - d * 0.7], [x + d * 0.8, y + d * 0.7], [x - d * 0.8, y - d * 0.7], [x - d * 0.8, y + d * 0.7]], 9, 6) }
        })
        const grid = Array.from({ length: 5 }, (_, i) => 30 + i * (height - 60) / 4)
        return (
          <>
            {grid.map(y => <line key={y} x1={0} x2={width} y1={y} y2={y} stroke={THEME.rule} strokeWidth={THEME.line.grid} />)}
            {areas.map(a => <ellipse key={a.year} cx={a.cx} cy={a.cy} rx={a.rx} ry={a.ry} transform={`rotate(${a.tilt} ${a.cx} ${a.cy})`} fill={color(String(a.year))} fillOpacity={THEME.bandOpacity} />)}
            <path d={path(quarters.map(q => [px(q.x), py(q.y)]))} fill="none" stroke={ROLE.reference} strokeWidth={THEME.line.baseline} strokeDasharray="5 4" />
            {quarters.map(q => <circle key={q.id} cx={px(q.x)} cy={py(q.y)} r={r} fill={color(q.id)} stroke={THEME.background} strokeWidth={2}><title>{`${q.id.slice(0, 4)}, quarter ${q.id.slice(-1)}`}</title></circle>)}
            {labels.map(({ q, at }) => <text key={q.id} x={at.x} y={at.y + 4} textAnchor="middle" fontSize={THEME.size.label} fill={MUTED} stroke={THEME.background} strokeWidth={3} paintOrder="stroke">{`Q${q.id.slice(-1)}`}</text>)}
            {names.map(a => <text key={a.year} x={a.at.x} y={a.at.y + size * 0.35} textAnchor="middle" fontSize={size} fontFamily="var(--serif)" fill={THEME.ink} stroke={THEME.background} strokeWidth={4} paintOrder="stroke">{familyName(a.genre)}</text>)}
          </>
        )
      }}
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
