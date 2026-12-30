'use client'

import { useState } from 'react'
import type { Outcome, PastForecast } from '@/analytics/site/observatory/forecast'
import type { ForecastResult } from '@/analytics/site/observatory/schemas'
import { day, dayIndex, num } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { INK, MUTED, ROLE, THEME } from '@/app/research/theme'
import { area, line, Reader, yearAxis } from './pieces'
import { steps } from './words'
import s from './forecast.module.css'

interface Point { date: string; seen?: number; p?: { low90: number; low50: number; middle: number; high50: number; high90: number }; after?: number }

/** Minutes through a year: heard, then projected. `after`: what was heard later, when it is known. */
export function Trajectory({ year, asOf, observed, seen, ahead, after = [], title }: {
  year: number; asOf: string; observed: number; title: string
  seen: Array<[string, number]>; ahead: PastForecast['path']; after?: Array<[string, number]>
}) {
  const [hover, setHover] = useState<number | null>(null)
  const later = after.filter(([d]) => d > asOf)
  const points: Point[] = [...seen.map(([date, v]): Point => ({ date, seen: v })), ...ahead.map(([date, low90, low50, middle, high50, high90]): Point => ({ date, p: { low90, low50, middle, high50, high90 } }))]
  for (const p of points) if (p.p) p.after = later.filter(([d]) => d <= p.date).at(-1)?.[1]
  const top = Math.max(...ahead.map(p => p[5]), ...seen.map(p => p[1]), ...later.map(p => p[1]), 1) * 1.02
  const start = asOf < `${year}-01-01` ? dayIndex(`${year}-01-01`) : dayIndex(asOf), read = hover == null ? null : points[hover]
  const last = ahead.at(-1), end = later.at(-1)
  return (
    <div>
      <Plot title={title}
        summary={`${num(observed)} minutes by ${day(asOf)}.${last ? ` Projected to reach ${num(last[3])} by the end of the year, with nine in ten simulated years between ${num(last[1])} and ${num(last[5])}.` : ''}${end ? ` In fact it was ${num(end[1])} by ${day(end[0])}.` : ''}`}
        x={yearAxis(year)} y={{ domain: [0, top], ticks: steps(top), label: 'Minutes', format: num }} height={w => (w < 600 ? 280 : 380)}
        legend={[{ name: 'Heard', color: ROLE.observed }, { name: 'Projected, median', color: ROLE.model, mark: 'dashed' }, { name: '50% and 90% of simulated years', color: ROLE.model, mark: 'band' }, ...(later.length ? [{ name: 'What happened next', color: ROLE.observed, mark: 'dotted' as const }] : [])]}>
        {c => {
          const at = (d: string, v: number): [number, number] => [c.x(dayIndex(d)), c.y(v)], now: [number, number] = [c.x(start), c.y(observed)]
          const band = (hi: 4 | 5, lo: 1 | 2) => area([now, ...ahead.map(p => at(p[0], p[hi]))], [now, ...ahead.map(p => at(p[0], p[lo]))])
          return (
            <>
              <path d={band(5, 1)} fill={ROLE.model} fillOpacity={THEME.bandOpacity} />
              <path d={band(4, 2)} fill={ROLE.model} fillOpacity={THEME.bandOpacity} />
              <path d={line([now, ...ahead.map(p => at(p[0], p[3]))])} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
              {later.length > 0 && <path d={line([now, ...later.map(p => at(...p))])} fill="none" stroke={INK} strokeWidth={THEME.line.data} strokeDasharray="2 4" />}
              {seen.length > 0 && <path d={line([...seen.map(p => at(...p)), now])} fill="none" stroke={ROLE.observed} strokeWidth={THEME.line.data} />}
              <circle cx={now[0]} cy={now[1]} r={THEME.marker / 2} fill={INK} stroke={THEME.background} strokeWidth={1.5} />
              {read && <line x1={c.x(dayIndex(read.date))} x2={c.x(dayIndex(read.date))} y1={10} y2={c.y(0)} stroke={MUTED} />}
              <Reader s={c} xs={points.map(p => dayIndex(p.date))} onRead={setHover} />
            </>
          )
        }}
      </Plot>
      <p className={s.reading} aria-live="polite">{read
        ? <><strong>{day(read.date)}</strong> {read.p ? <>projected {num(read.p.middle)}, 90% range {num(read.p.low90)} to {num(read.p.high90)}{read.after != null && <>; in fact {num(read.after)}</>}</> : <>heard {num(read.seen!)}</>}</>
        : 'Point at the chart to read a date.'}</p>
    </div>
  )
}

export const seenIn = (f: ForecastResult): Array<[string, number]> => f.trajectory.flatMap(p => (p.observed == null ? [] : [[p.date, p.observed] as [string, number]]))
export const aheadIn = (f: ForecastResult): PastForecast['path'] => f.trajectory.flatMap(p => (p.projected ? [[p.date, p.projected.low90, p.projected.low50, p.projected.estimate, p.projected.high50, p.projected.high90] as PastForecast['path'][number]] : []))
export const heard = (o: Outcome | null, until: string) => (o?.running ?? []).filter(([d]) => d <= until)
