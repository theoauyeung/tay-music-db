'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { daysBetween } from '@/analytics/site/calendar'
import type { Race, RaceArtist } from '@/analytics/site/annual/race'
import { fmtDay, INK, label, MetricToggle, MUTED, num, ROW, SectionHead, type Metric } from '@/app/components/editorial'
import { COMMUNITY_COLORS, DataTable } from '@/app/observatory/parts'
import s from './yearly.module.css'

/** The Observatory's four checked hues, then ink and stone: every pair can be told apart on ivory. */
const COLORS = [...COMMUNITY_COLORS, INK, '#8A8A80']
const H = 360, TOP = 16, BOTTOM = 28, LEFT = 44

/** A colour belongs to an artist, so it stays when the metric changes. */
export function raceColors(race: Race): Map<string, string> {
  const out = new Map(race.field.plays.map((key, i) => [key, COLORS[i]]))
  const taken = new Set(race.field.minutes.map(key => out.get(key)))
  const free = COLORS.filter(c => !taken.has(c))
  for (const key of race.field.minutes) if (!out.has(key)) out.set(key, free.shift()!)
  return out
}

function niceStep(max: number) {
  const raw = Math.max(max, 4) / 4
  const p = 10 ** Math.floor(Math.log10(raw))
  return Math.max(1, [1, 2, 2.5, 5, 10].map(k => k * p).find(v => v >= raw)!)
}

export function RaceChart({ race, year, complete, metric, onMetric }: { race: Race; year: number; complete: boolean; metric: Metric; onMetric: (m: Metric) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1120)
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setWidth(Math.max(280, el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const colors = raceColors(race)
  const byKey = new Map(race.artists.map(a => [a.key, a]))
  const field = race.field[metric].map(k => byKey.get(k)!)
  const last = race.days.length - 1
  const unit = metric === 'plays' ? 'play' : 'minute'

  const wide = width >= 700
  const yearDays = daysBetween(`${year}-01-01`, `${year + 1}-01-01`)
  // The months still to come leave room for the names; late in the year they need a margin
  const right = wide && last > yearDays * 0.84 ? 150 : 12
  const x = (day: number) => LEFT + day / (yearDays - 1) * (width - LEFT - right)
  const top = Math.max(...field.map(a => a.totals[metric][last]), 1)
  const step = niceStep(top)
  const yMax = Math.ceil(top / step) * step
  const y = (v: number) => TOP + (1 - v / yMax) * (H - TOP - BOTTOM)
  const months = Array.from({ length: 12 }, (_, m) => `${year}-${String(m + 1).padStart(2, '0')}-01`)
  const monthX = (m: string) => x(daysBetween(`${year}-01-01`, m))

  // Names at the line ends, except where one would sit on a better-placed artist's
  const labelled: Array<{ a: RaceArtist; y: number }> = []
  if (wide) for (const a of field) {
    const ly = y(a.totals[metric][last])
    if (labelled.every(l => Math.abs(l.y - ly) >= 16)) labelled.push({ a, y: ly })
  }

  const move = (e: PointerEvent) => {
    const px = e.clientX - box.current!.getBoundingClientRect().left
    setAt(Math.min(last, Math.max(0, Math.round((px - LEFT) / (width - LEFT - right) * (yearDays - 1)))))
  }
  const key = (e: KeyboardEvent) => {
    const from = at ?? last
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, PageUp: from - 30, PageDown: from + 30, Home: 0, End: last }[e.key]
    if (to == null) { if (e.key === 'Escape') setAt(null); return }
    e.preventDefault()
    setAt(Math.min(last, Math.max(0, to)))
  }

  const day = at ?? last
  const standings = [...field].sort((a, b) => (a.ranks[metric][day] || 1e9) - (b.ranks[metric][day] || 1e9))
  const leaders = race.leaders[metric]
  const monthEnds = race.days.flatMap((d, i) => (i === last || race.days[i + 1].slice(0, 7) !== d.slice(0, 7) ? [i] : []))
  const flip = x(day) > width / 2

  return (
    <section className={s.section}>
      <SectionHead title="The Race to Number One"><MetricToggle label="Race by" value={metric} onChange={onMetric} /></SectionHead>
      <p className={s.comparison}>
        {field[0].name} {complete ? 'finished the year in front' : 'leads'}. Days at number one: {leaders.slice(0, 5).map(l => `${l.name} ${l.days}`).join(', ')}{leaders.length > 5 ? `, and ${leaders.length - 5} more` : ''}.
      </p>
      <ol className={s.legend}>
        {field.map(a => (
          <li key={a.key}><i style={{ background: colors.get(a.key) }} /><b>{a.ranks[metric][last]}</b> {a.name} <span>{num(a.totals[metric][last])}</span></li>
        ))}
      </ol>
      <div ref={box} className={s.chart} tabIndex={0} role="group" onKeyDown={key} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        aria-label={`Running total of ${unit}s by artist through ${fmtDay(race.days[last], { day: 'numeric', month: 'long' })}. Use the arrow keys to read a day; the table below has every month.`}>
        <svg width={width} height={H} aria-hidden>
          {last < yearDays - 1 && <rect x={x(last)} y={TOP} width={x(yearDays - 1) - x(last)} height={H - TOP - BOTTOM} fill="#EFECE3" />}
          {Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step).map(v => (
            <g key={v}>
              <line x1={LEFT} x2={x(yearDays - 1)} y1={y(v)} y2={y(v)} stroke={v ? ROW : INK} />
              <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" className={s.tick}>{num(v)}</text>
            </g>
          ))}
          {months.map(m => <text key={m} x={monthX(m)} y={H - 8} className={s.tick}>{fmtDay(m, { month: wide ? 'short' : 'narrow' })}</text>)}
          {at != null && <line x1={x(day)} x2={x(day)} y1={TOP} y2={H - BOTTOM} stroke={MUTED} />}
          {[...field].reverse().map(a => (
            <g key={a.key}>
              <path d={a.totals[metric].map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')} fill="none" stroke={colors.get(a.key)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={x(day)} cy={y(a.totals[metric][day])} r={4} fill={colors.get(a.key)} stroke="#F7F5EF" strokeWidth={2} />
            </g>
          ))}
          {at == null && labelled.map(l => <text key={l.a.key} x={x(last) + 10} y={l.y + 4} className={s.lineName}>{l.a.name.length > 20 ? `${l.a.name.slice(0, 19)}…` : l.a.name}</text>)}
        </svg>
        {at != null && (
          <div className={s.tip} role="status" style={flip ? { right: width - x(day) + 12 } : { left: x(day) + 12 }}>
            <div style={label}>{fmtDay(race.days[day], { day: 'numeric', month: 'long' }).toUpperCase()}</div>
            <ol>
              {standings.map(a => (
                <li key={a.key}><i style={{ background: colors.get(a.key) }} /><span>{a.ranks[metric][day] || '–'}</span><b>{num(a.totals[metric][day])}</b><em className="clip">{a.name}</em></li>
              ))}
            </ol>
          </div>
        )}
      </div>
      {metric === 'plays' && <p className={s.note}>Lines count actual plays. Ranks use weighted credit, so an artist often heard as a guest can sit above their rank.</p>}
      <DataTable title="Totals at the end of each month" head={['Artist', ...monthEnds.map(i => fmtDay(race.days[i], { day: 'numeric', month: 'short' }))]}
        rows={field.map(a => [a.name, ...monthEnds.map(i => (a.ranks[metric][i] ? `${num(a.totals[metric][i])} (no. ${a.ranks[metric][i]})` : '–'))])} />
    </section>
  )
}
