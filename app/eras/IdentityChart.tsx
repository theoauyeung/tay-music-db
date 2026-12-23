'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { familyName, UNCLASSIFIED, type GenreId } from '@/analytics/site/eras/taxonomy'
import type { Chapter, EraArchive } from '@/analytics/site/eras/types'
import { INK, label, MUTED, SectionHead } from '@/app/components/editorial'
import { DataTable } from '@/app/observatory/parts'
import { GENRE_COLORS } from './colors'
import { pct, quarterName } from './format'
import s from './eras.module.css'

const H = 400, TOP = 10, BOTTOM = 44, LEFT = 40, RIGHT = 12

/** 100% stacked areas, one observation per quarter. The points are the data; the lines between them only connect neighbours, and a silent quarter breaks them. */
export function IdentityChart({ archive, selected, onSelect }: { archive: EraArchive; selected: string; onSelect: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1120)
  const [at, setAt] = useState<number | null>(null)
  const [focus, setFocus] = useState<GenreId | null>(null)
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setWidth(Math.max(280, el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const { chapters } = archive
  const last = chapters.length - 1
  const stack: GenreId[] = [...archive.families, UNCLASSIFIED]
  const x = (i: number) => LEFT + (last ? i / last : 0.5) * (width - LEFT - RIGHT)
  const y = (v: number) => TOP + (1 - v) * (H - TOP - BOTTOM)
  const share = (c: Chapter, g: GenreId) => c.genres.find(k => k.id === g)?.share ?? 0
  const base = (c: Chapter, k: number) => stack.slice(0, k).reduce((sum, g) => sum + share(c, g), 0)
  const runs: number[][] = []
  chapters.forEach((c, i) => {
    if (c.status === 'empty') return
    if (i > 0 && chapters[i - 1].status !== 'empty') runs[runs.length - 1].push(i)
    else runs.push([i])
  })
  const area = (run: number[], k: number) => {
    // A quarter alone between silent ones still needs a width
    const pts = run.length > 1 ? run.map(i => [x(i), i]) : [[x(run[0]) - 8, run[0]], [x(run[0]) + 8, run[0]]]
    const line = (level: number, xs: number[][]) => xs.map(([px, i]) => `${px.toFixed(1)} ${y(base(chapters[i], level)).toFixed(1)}`).join('L')
    return `M${line(k + 1, pts)}L${line(k, [...pts].reverse())}Z`
  }

  const nearest = (e: PointerEvent) => Math.min(last, Math.max(0, Math.round((e.clientX - box.current!.getBoundingClientRect().left - LEFT) / (width - LEFT - RIGHT) * last)))
  const sel = chapters.findIndex(c => c.id === selected)
  const key = (e: KeyboardEvent) => {
    const from = at ?? sel
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(chapters[from].id); return }
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[e.key]
    if (to == null) { if (e.key === 'Escape') setAt(null); return }
    e.preventDefault()
    setAt(Math.min(last, Math.max(0, to)))
  }
  const shown = at == null ? null : chapters[at]
  const every = width < 700 ? 2 : 1
  const partial = (c: Chapter) => c.status === 'partial' || c.status === 'current'

  return (
    <section className={s.section}>
      <SectionHead title="An Evolving Musical Identity" size={36} />
      <p className={s.lede}>How each quarter’s listening time divides between genre families. Choose a family to follow it, or a quarter to open its chapter.</p>
      <ul className={s.legend}>
        {stack.map(g => (
          <li key={g}><button type="button" aria-pressed={focus === g} onClick={() => setFocus(focus === g ? null : g)}><i style={{ background: GENRE_COLORS[g] }} />{familyName(g)}</button></li>
        ))}
      </ul>
      <div ref={box} className={s.chart} tabIndex={0} role="group" onKeyDown={key} onPointerMove={e => setAt(nearest(e))} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onClick={e => onSelect(chapters[nearest(e as unknown as PointerEvent)].id)}
        aria-label="Genre families as a share of listening time, by quarter. Use the arrow keys to read a quarter and Enter to open its chapter; the table below has every figure.">
        <svg width={width} height={H} aria-hidden>
          {stack.map((g, k) => runs.map(run => (
            <path key={`${g}${run[0]}`} d={area(run, k)} fill={GENRE_COLORS[g]} opacity={focus && focus !== g ? 0.16 : 1} stroke="#F7F5EF" strokeWidth={1.5} strokeLinejoin="round" className={s.area} />
          )))}
          {[0, 0.5, 1].map(v => <text key={v} x={LEFT - 8} y={y(v) + (v === 1 ? 9 : v ? 4 : 0)} textAnchor="end" className={s.tick}>{v * 100}%</text>)}
          {chapters.map((c, i) => c.status === 'empty' && <text key={c.id} x={x(i)} y={y(0.5)} textAnchor="middle" className={s.tick}>No listening</text>)}
          {chapters.map((c, i) => (i % every === 0 || i === sel) && (every === 1 || i === sel || Math.abs(i - sel) > 1) && (
            <text key={c.id} x={x(i)} y={H - 26} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} className={s.tick} style={i === sel ? { fontWeight: 600, fill: INK } : undefined}>Q{c.quarter}{partial(c) ? '*' : ''}</text>
          ))}
          {chapters.map((c, i) => (i === 0 || c.quarter === 1) && <text key={c.id} x={x(i)} y={H - 9} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} className={s.year}>{c.year}</text>)}
          <line x1={x(sel)} x2={x(sel)} y1={TOP} y2={H - BOTTOM} stroke={INK} strokeWidth={2} />
          <path d={`M${x(sel) - 5} ${H - BOTTOM + 7}h10l-5 -6z`} fill={INK} />
          {at != null && at !== sel && <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} stroke="#F7F5EF" strokeWidth={2} />}
        </svg>
        {shown && at != null && (
          <div className={s.tip} role="status" style={x(at) > width / 2 ? { right: width - x(at) + 14 } : { left: x(at) + 14 }}>
            <div style={label}>{quarterName(shown).toUpperCase()}</div>
            <p>{shown.title}{partial(shown) ? ' (incomplete)' : ''}</p>
            {shown.status === 'empty' ? <span>No listening recorded</span> : (
              <ol>{[...stack].reverse().filter(g => share(shown, g) > 0).map(g => <li key={g} style={{ fontWeight: focus === g ? 600 : 400 }}><i style={{ background: GENRE_COLORS[g] }} /><span>{familyName(g)}</span><b>{(share(shown, g) * 100).toFixed(1)}%</b></li>)}</ol>
            )}
          </div>
        )}
      </div>
      <p className={s.note} style={{ color: MUTED }}>{chapters.some(partial) && '* Incomplete quarter. '}{(archive.classified * 100).toFixed(0)}% of all listening time has a known genre.</p>
      <DataTable title="Every quarter in figures" head={['Quarter', ...stack.map(familyName)]} rows={chapters.map(c => [`${quarterName(c)}${partial(c) ? ' *' : ''}`, ...stack.map(g => (c.status === 'empty' ? '–' : pct(share(c, g))))])} />
    </section>
  )
}
