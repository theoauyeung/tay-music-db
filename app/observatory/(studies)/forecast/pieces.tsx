'use client'

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { ForecastYear, Kind, Name, PastForecast } from '@/analytics/site/observatory/forecast'
import { Artwork } from '@/app/components/Artwork'
import { day, dayIndex } from '@/app/observatory/parts'
import type { Axis, Scales } from '@/app/research/Plot'
import { dateOf } from './words'
import s from './forecast.module.css'

/** Title of a page of the Forecast. */
export function Head({ label, title, line, children }: { label: string; title: string; line: string; children?: ReactNode }) {
  return (
    <header className={s.head}>
      <p className={s.label}>{label}</p>
      <h1>{title}</h1>
      <p className={s.line}>{line}</p>
      {children}
    </header>
  )
}

export function Section({ id, title, lead, aside, children }: { id: string; title: string; lead?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={s.section} aria-labelledby={id}>
      <div className={s.sectionHead}><h2 id={id}>{title}</h2>{aside}</div>
      {lead && <p className={s.lead}>{lead}</p>}
      {children}
    </section>
  )
}

export function Face({ who, kind, size = 40 }: { who: Name | undefined; kind: Kind; size?: number }) {
  return <Artwork src={who?.image_url} alt="" kind={kind === 'artists' ? 'artist' : 'album'} size={size} />
}
export const Who = ({ who }: { who: Name | undefined }) => <span className={s.who}>{who?.name ?? 'Unknown'}{who?.artist_name && <small>{who.artist_name}</small>}</span>
export const Dot = ({ color }: { color: string }) => <i className={s.dot} style={{ background: color }} aria-hidden />

/** A file of the archive. The last one stays while the next is on its way. */
export function useFile<T>(query: string | null): { data: T | null; loading: boolean; failed: boolean; retry: () => void } {
  const [state, set] = useState<{ query: string | null; data: T | null; failed: boolean }>({ query: null, data: null, failed: false }), [tries, setTries] = useState(0)
  useEffect(() => {
    if (!query) return
    let gone = false
    fetch(`/api/observatory/forecast?${query}`).then(r => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(data => { if (!gone) set({ query, data: data as T, failed: false }) })
      .catch(() => { if (!gone) set(old => ({ ...old, query, failed: true })) })
    return () => { gone = true }
  }, [query, tries])
  return { data: state.data, loading: !!query && state.query !== query, failed: state.failed && state.query === query, retry: () => setTries(tries + 1) }
}
/** On 1 January the newest file can already belong to the next year while this page is still of the last. */
export const Moved = () => <p className={s.quiet}>A new year of forecasts has just begun. This page follows within the hour; earlier dates still work.</p>
export const Failed = ({ retry }: { retry: () => void }) => <p className={s.quiet} role="alert">This could not be loaded just now. <button type="button" className={s.text} onClick={retry}>Try again</button></p>

export function Pick({ label, value, onChange, children }: { label: string; value: string | number; onChange: (v: string) => void; children: ReactNode }) {
  return <label className={s.pick}><span>{label}</span><select value={value} onChange={e => onChange(e.target.value)}>{children}</select></label>
}

/** Move through the forecasts of a year. */
export function Scrubber({ year, forecasts, at, onChange, note, slower = 1 }: { year: number; forecasts: PastForecast[]; at: number; onChange: (i: number) => void; note?: ReactNode; slower?: number }) {
  const [playing, setPlaying] = useState(false), last = forecasts.length - 1
  // Drawing the page again, as pointing at the chart does, must not start the wait anew
  const change = useRef(onChange)
  useEffect(() => { change.current = onChange })
  useEffect(() => {
    if (!playing) return
    if (at >= last) { setPlaying(false); return }
    const t = setTimeout(() => change.current(at + 1), (forecasts.length > 20 ? 220 : 700) * slower)
    return () => clearTimeout(t)
  }, [playing, at, last, slower, forecasts.length])
  return (
    <div className={s.scrubber}>
      <button type="button" className={s.button} disabled={!last} onClick={() => { if (!playing && at >= last) onChange(0); setPlaying(!playing) }}>{playing ? 'Pause' : 'Play the year'}</button>
      <div>
        <p><strong>{dateOf(forecasts[at], year)}</strong>{note}</p>
        <input type="range" disabled={!last} min={0} max={last} value={at} aria-label="Date of the forecast" aria-valuetext={dateOf(forecasts[at], year)} onChange={e => { setPlaying(false); onChange(Number(e.target.value)) }} />
      </div>
    </div>
  )
}

// ─── Drawing ─────────────────────────────────────────────────────────────────

export const line = (points: Array<[number, number]>) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')
export const area = (top: Array<[number, number]>, bottom: Array<[number, number]>) => `${line(top)}${line([...bottom].reverse()).replace('M', 'L')}Z`

/** The days of a year, with its months. */
export function yearAxis(year: number, from = `${year}-01-01`): Axis {
  const start = dayIndex(from), ticks = Array.from({ length: 12 }, (_, m) => dayIndex(`${year}-${String(m + 1).padStart(2, '0')}-01`))
  return { domain: [start, dayIndex(`${year}-12-31`)], ticks: ticks.filter(t => t >= start), label: '', format: v => day(new Date(v * 86_400_000).toISOString().slice(0, 10), { month: 'short' }).slice(0, 3) }
}

/** Finds the nearest of `xs` under the pointer. */
export function Reader({ s: scale, xs, onRead }: { s: Scales; xs: number[]; onRead: (i: number | null) => void }) {
  const read = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect(), at = (e.clientX - box.left) / box.width * scale.width
    onRead(xs.reduce((best, x, i) => (Math.abs(scale.x(x) - at) < Math.abs(scale.x(xs[best]) - at) ? i : best), 0))
  }
  return <rect x={0} y={0} width={scale.width} height={scale.height} fill="transparent" onPointerMove={read} onPointerDown={read} onPointerLeave={() => onRead(null)} />
}

/** Names at the ends of lines, moved apart where they would touch. */
export function apart(ys: number[], gap = 15) {
  const order = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y)
  for (let k = 1; k < order.length; k++) order[k].y = Math.max(order[k].y, order[k - 1].y + gap)
  const out: number[] = []
  for (const o of order) out[o.i] = o.y
  return out
}

/** The whole year once it has arrived, the opening part until then. */
export function useYear(opening: ForecastYear) {
  const file = useFile<ForecastYear>(`year=${opening.year}`)
  return { ...file, year: file.data ?? opening, complete: !!file.data }
}
