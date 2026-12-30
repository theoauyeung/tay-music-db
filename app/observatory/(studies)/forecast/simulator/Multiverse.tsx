'use client'

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { openFutures, quantile, type Futures, type FuturesFile, type Name } from '@/analytics/site/observatory/forecast'
import { Choice, dayIndex, num } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { INK, MUTED, THEME } from '@/app/research/theme'
import { apart, area, Dot, Face, Failed, line, Moved, Section, useFile, yearAxis } from '../pieces'
import { chance, colorIn, steps } from '../words'
import s from '../forecast.module.css'

type Layout = 'winner' | 'total'

export function Multiverse({ file, names, leaders, year }: { file: string; names: Record<string, Name>; leaders: string[]; year: number }) {
  const { data: f, loading, failed, retry } = useFile<FuturesFile>(`futures=${file}`)
  const all = useMemo(() => f && openFutures(f), [f])
  const [layout, setLayout] = useState<Layout>('winner'), [chosen, setChosen] = useState(0)
  const pick = Math.min(chosen, (f?.draws ?? 1) - 1)
  return (
    <Section id="multiverse" title="The Multiverse" lead="Each dot is one simulated year, in the colour of the artist who wins it. Pick one, or shuffle, to see how that year goes."
      aside={<Choice label="Order of the dots" value={layout} onChange={setLayout} options={[['winner', 'By winner'], ['total', 'By total minutes']]} />}>
      {failed ? <Failed retry={retry} /> : f && f.year !== year ? <Moved /> : !f || !all ? <p className={s.quiet} role="status">Loading 2,000 years…</p> : (
        <div data-loading={loading}><div className={s.multiverse} data-loading={loading}>
          <div>
            <Winners f={f} all={all} names={names} leaders={leaders} />
            <Dots f={f} all={all} leaders={leaders} layout={layout} chosen={pick} onPick={setChosen} />
            <div className={s.shuffle}>
              <button type="button" className={s.button} onClick={() => setChosen(Math.floor(Math.random() * f.draws))}>Shuffle</button>
              <button type="button" className={s.text} onClick={() => setChosen((pick + f.draws - 1) % f.draws)}>Previous</button>
              <button type="button" className={s.text} onClick={() => setChosen((pick + 1) % f.draws)}>Next</button>
            </div>
          </div>
          <OneYear f={f} all={all} i={pick} names={names} leaders={leaders} />
        </div><Courses f={f} all={all} i={pick} names={names} leaders={leaders} year={year} /></div>
      )}
    </Section>
  )
}

function tally(f: FuturesFile, all: Futures, leaders: string[]) {
  const wins = new Map<string | null, number>()
  for (const n of all.winners) { const id = n == null ? null : f.ids[n]; wins.set(id, (wins.get(id) ?? 0) + 1) }
  const own = leaders.filter(id => wins.has(id)).map(id => ({ id: id as string | null, n: wins.get(id)! })).sort((a, b) => b.n - a.n), other = f.draws - own.reduce((t, x) => t + x.n, 0)
  return { own, other, artists: [...wins.keys()].filter(id => id && !leaders.includes(id)).length }
}

function Winners({ f, all, names, leaders }: { f: FuturesFile; all: Futures; names: Record<string, Name>; leaders: string[] }) {
  const { own, other, artists } = useMemo(() => tally(f, all, leaders), [f, all, leaders])
  return (
    <ul className={s.winners}>
      {own.map(x => <li key={x.id}><Dot color={colorIn(leaders, x.id)} />{names[x.id!]?.name}<strong>{chance(x.n / f.draws)}</strong><small>{num(x.n)} years</small></li>)}
      {other > 0 && <li><Dot color={THEME.faint} />{artists > 0 ? `${artists} other ${artists === 1 ? 'artist' : 'artists'}` : 'Someone new'}<strong>{chance(other / f.draws)}</strong><small>{num(other)} years</small></li>}
    </ul>
  )
}

function Dots({ f, all, leaders, layout, chosen, onPick }: { f: FuturesFile; all: Futures; leaders: string[]; layout: Layout; chosen: number; onPick: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(680)
  useEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => setWidth(Math.max(280, el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const color = useMemo(() => all.winners.map(n => colorIn(leaders, n == null ? null : f.ids[n])), [all, f, leaders])
  const { at, height, size, order, ticks } = useMemo(() => {
    const ranked = [...leaders.map(id => colorIn(leaders, id)), THEME.faint], group = color.map(c => ranked.indexOf(c)), n = f.draws
    const wins = ranked.map((_, g) => group.filter(x => x === g).length), first = ranked.map((_, g) => g).sort((a, b) => (a === ranked.length - 1 ? 1 : b === ranked.length - 1 ? -1 : wins[b] - wins[a]))
    if (layout === 'winner') {
      const cell = Math.max(6.5, Math.min(11, Math.sqrt(width * 330 / n))), across = Math.floor(width / cell)
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => first.indexOf(group[a]) - first.indexOf(group[b]) || a - b), at = new Array<[number, number]>(n)
      order.forEach((i, k) => { at[i] = [(k % across + 0.5) * cell, (Math.floor(k / across) + 0.5) * cell] })
      return { at, order, size: cell * 0.38, height: Math.ceil(n / across) * cell, ticks: [] as Array<{ x: number; name: string }> }
    }
    // A pile of dots for every stretch of minutes. The few most extreme years share the first and the last pile
    const sorted = [...all.finals].sort((a, b) => a - b), low = quantile(sorted, 0.005), high = Math.max(low + 1, quantile(sorted, 0.985))
    const piles = Math.floor(width / 9), pile = (v: number) => Math.max(0, Math.min(piles - 1, Math.floor((v - low) / (high - low) * piles)))
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pile(all.finals[a]) - pile(all.finals[b]) || first.indexOf(group[a]) - first.indexOf(group[b]))
    const inPile = new Array<number>(piles).fill(0), spot = new Array<[number, number]>(n)
    for (const i of order) { const p = pile(all.finals[i]); spot[i] = [p, inPile[p]++] }
    const tallest = Math.max(...inPile), step = Math.min(7.5, 330 / tallest), height = tallest * step + 24
    return {
      at: spot.map(([p, k]): [number, number] => [(p + 0.5) * width / piles, height - 24 - (k + 0.5) * step]), order, size: Math.min(3.2, Math.max(1.6, step * 0.42)), height,
      ticks: [0, 0.25, 0.5, 0.75, 1].map(q => ({ x: q * width, name: num(Math.round((low + q * (high - low)) / 100) * 100) })),
    }
  }, [all, color, f.draws, layout, leaders, width])
  // One path per colour: 2,000 elements would make the page slow
  const paths = useMemo(() => [...new Set(color)].map(c => ({ c, d: at.map(([x, y], i) => (color[i] === c ? `M${(x - size).toFixed(1)} ${y.toFixed(1)}a${size.toFixed(1)} ${size.toFixed(1)} 0 1 0 ${(2 * size).toFixed(1)} 0a${size.toFixed(1)} ${size.toFixed(1)} 0 1 0 ${(-2 * size).toFixed(1)} 0` : '')).join('') })), [at, color, size])
  const press = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * width, y = (e.clientY - r.top) / r.height * height
    let best = 0, near = Infinity
    at.forEach(([a, b], i) => { const d = (a - x) ** 2 + (b - y) ** 2; if (d < near) { near = d; best = i } })
    if (near < 400) onPick(best)
  }
  const key = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    onPick(order[(order.indexOf(chosen) + by + order.length) % order.length])
  }
  const [cx, cy] = at[chosen]
  return (
    <div ref={box} className={s.dots}>
      <svg viewBox={`0 0 ${width} ${height}`} height={height} role="application" tabIndex={0} aria-label={`${num(f.draws)} simulated years, ${layout === 'winner' ? 'grouped by winner' : 'by total minutes'}. Arrow keys move from one to the next. Year ${num(chosen + 1)} is open.`} onPointerDown={press} onPointerMove={e => { if (e.buttons) press(e) }} onKeyDown={key}>
        {paths.map(p => <path key={p.c} d={p.d} fill={p.c} />)}
        {layout === 'total' && <line x1={0} x2={width} y1={height - 23} y2={height - 23} stroke={INK} />}
        {ticks.map((t, i) => <text key={i} x={t.x} y={height - 7} fontSize={THEME.size.tick} fill={MUTED} textAnchor={i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle'}>{t.name}{i === ticks.length - 1 ? '+' : ''}</text>)}
        <circle cx={cx} cy={cy} r={size + 3.5} fill="none" stroke={THEME.background} strokeWidth={4} /><circle cx={cx} cy={cy} r={size + 3} fill="none" stroke={INK} strokeWidth={2} />
      </svg>
      {layout === 'total' && <p className={s.small}>Minutes in the whole year. Taller piles are more likely totals.</p>}
    </div>
  )
}

interface One { f: FuturesFile; all: Futures; i: number; names: Record<string, Name>; leaders: string[] }
const reader = (f: FuturesFile, names: Record<string, Name>) => ({ who: (n: number | null) => (n == null ? null : f.ids[n]), name: (n: number | null) => (n == null ? 'Someone not heard yet' : names[f.ids[n]]?.name ?? 'Unknown') })

function OneYear({ f, all, i, names, leaders }: One) {
  const y = useMemo(() => all.year(i), [all, i]), total = y.total[y.total.length - 1]
  const sorted = useMemo(() => [...all.finals].sort((a, b) => a - b), [all]), below = sorted.filter(v => v < total).length / f.draws
  const { who, name } = reader(f, names)
  return (
    <div className={s.oneYear} aria-live="polite">
      <p className={s.label}>SIMULATED YEAR {num(i + 1)} OF {num(f.draws)}</p>
      <h3>{name(y.top[0].n)} in first place.</h3>
      <p>{num(total)} minutes in all, {below < 0.1 ? 'one of the quietest tenth of the simulated years' : below > 0.9 ? 'one of the busiest tenth of the simulated years' : `more than in ${Math.round(below * 100)}% of the simulated years`}.</p>
      <ol className={s.yearTop}>{y.top.map((t, p) => <li key={p}><b>{p + 1}</b><Face who={t.n == null ? undefined : names[f.ids[t.n]]} kind="artists" size={28} /><span><Dot color={colorIn(leaders, who(t.n))} />{name(t.n)}</span><strong>{num(t.amount)}</strong></li>)}</ol>
    </div>
  )
}

/** How the open year gets to its end: the total, and its first five. */
function Courses({ f, all, i, names, leaders, year }: One & { year: number }) {
  const y = useMemo(() => all.year(i), [all, i]), total = y.total[y.total.length - 1], { who, name } = reader(f, names)
  const start = Math.max(dayIndex(`${year}-01-01`), dayIndex(f.as_of)), xs = [start, ...f.dates.map(dayIndex)], five = y.top.filter(t => t.path)
  // Late in the year only what is left of it is drawn
  const axis = yearAxis(year, start > dayIndex(`${year}-10-01`) ? f.as_of : undefined)
  const highest = Math.max(...five.map(t => t.amount), 1) * 1.05
  const middle = useMemo(() => {
    const ends = f.dates.map((_, d) => all.totalsOn(d))
    return { low: ends.map(v => quantile(v, 0.05)), high: ends.map(v => quantile(v, 0.95)) }
  }, [all, f])
  const tall = Math.max(...middle.high, total) * 1.03
  return (
    <div className={s.courses}>
      <Plot title="How its total grows" summary={`From ${num(f.observed)} to ${num(total)} minutes.`} x={axis} y={{ domain: [0, tall], ticks: steps(tall), label: 'Minutes', format: num }} height={260}
        legend={[{ name: 'This year', color: INK }, { name: '90% of all years', color: THEME.roles.model, mark: 'band' }]}>
        {c => <>
          <path d={area([[c.x(start), c.y(f.observed)], ...middle.high.map((v, k): [number, number] => [c.x(xs[k + 1]), c.y(v)])], [[c.x(start), c.y(f.observed)], ...middle.low.map((v, k): [number, number] => [c.x(xs[k + 1]), c.y(v)])])} fill={THEME.roles.model} fillOpacity={THEME.bandOpacity} />
          <path d={line([f.observed, ...y.total].map((v, k) => [c.x(xs[k]), c.y(v)]))} fill="none" stroke={INK} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
        </>}
      </Plot>
      <Plot title="How its top five gets there" summary={five.map((t, p) => `${p + 1}. ${name(t.n)}, ${num(t.amount)} minutes`).join('. ')} x={{ ...axis, domain: [axis.domain[0], axis.domain[1] + (axis.domain[1] - axis.domain[0]) * 0.42] }} y={{ domain: [0, highest], ticks: steps(highest), label: 'Minutes', format: num }} height={286}>
        {c => {
          const ends = apart(five.map(t => c.y(t.amount)))
          return five.map((t, p) => {
            const from = t.n == null ? 0 : f.so_far[t.n]
            return <g key={p}>
              <path d={line([from, ...t.path!].map((v, k) => [c.x(xs[k]), c.y(v)]))} fill="none" stroke={colorIn(leaders, who(t.n))} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
              <text x={c.x(axis.domain[1]) + 8} y={ends[p] + 4} fontSize={THEME.size.label} fill={INK}>{name(t.n)}</text>
            </g>
          })
        }}
      </Plot>
    </div>
  )
}
