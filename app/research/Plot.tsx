'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MUTED, THEME } from './theme'
import s from './research.module.css'

export interface Axis { domain: [number, number]; ticks: number[]; label: string; format?: (v: number) => string }
export interface Scales { x: (v: number) => number; y: (v: number) => number; width: number; height: number }
export interface LegendItem { name: string; color: string; mark?: 'line' | 'dashed' | 'dotted' | 'band' | 'dot' }

const RIGHT = 12, TOP = 10, BOTTOM = 26

/**
 * The frame every research chart is drawn in: title, legend, grid and axes in the
 * site's theme. It redraws at the width it gets, so text stays readable on a phone.
 * The chart itself is `children`, drawn with the scales it is given.
 */
export function Plot({ kicker, title, summary, x, y, legend = [], height: tall = THEME.height, bare, children }: {
  /** Number and kind of figure, above the title. */
  kicker?: string
  title: string
  /** What the chart shows, in words, for anyone who cannot see it. */
  summary: string
  x: Axis; y: Axis; legend?: LegendItem[]
  /** A number, or a height for the width available. */
  height?: number | ((width: number) => number)
  /** No baseline: for tables and maps, which have none. */
  bare?: boolean
  children: (scales: Scales) => ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(THEME.width.full)
  const height = typeof tall === 'number' ? tall : tall(width)
  useEffect(() => {
    const el = box.current!
    const ro = new ResizeObserver(() => setWidth(Math.max(260, el.clientWidth)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Room for the longest name on the left axis
  const LEFT = Math.max(44, Math.max(0, ...y.ticks.map(v => (y.format ?? String)(v).length)) * THEME.size.tick * 0.6 + 12)
  const scale = ([lo, hi]: [number, number], from: number, to: number) => (v: number) => from + (v - lo) / (hi - lo || 1) * (to - from)
  const px = scale(x.domain, LEFT, width - RIGHT), py = scale(y.domain, height - BOTTOM, TOP)
  // On a narrow screen every second label is left out
  const every = x.ticks.length > 1 && (width - LEFT - RIGHT) / x.ticks.length < 48 ? 2 : 1
  const name = x.format ?? String
  // About half a label's width, so that the last one is not cut off at the edge
  const half = (v: number) => name(v).length * THEME.size.tick * 0.28
  const text = { fontSize: THEME.size.tick, fill: MUTED }
  return (
    <figure className={s.figure}>
      <figcaption>{kicker && <small>{kicker.toUpperCase()}</small>}{title}</figcaption>
      {legend.length > 1 && <ul className={s.legend}>{legend.map(l => <li key={l.name}><Key item={l} />{l.name}</li>)}</ul>}
      <p className={s.axisLabel}>{y.label}</p>
      <div ref={box} className={s.plot}>
        <svg viewBox={`0 0 ${width} ${height}`} height={height} role="img" aria-label={summary}>
          {y.ticks.map(v => (
            <g key={v}>
              <line x1={LEFT} x2={width - RIGHT} y1={py(v)} y2={py(v)} stroke={THEME.rule} strokeWidth={THEME.line.grid} />
              <text x={LEFT - 8} y={py(v) + 4} textAnchor="end" {...text}>{(y.format ?? String)(v)}</text>
            </g>
          ))}
          {children({ x: px, y: py, width, height })}
          {!bare && <line x1={LEFT} x2={width - RIGHT} y1={height - BOTTOM} y2={height - BOTTOM} stroke={THEME.ink} strokeWidth={THEME.line.axis} />}
          {x.ticks.map((v, i) => i % every === 0 && <text key={v} x={Math.min(px(v), width - half(v))} y={height - 8} textAnchor="middle" {...text}>{name(v)}</text>)}
        </svg>
      </div>
      <p className={s.axisLabel} style={{ textAlign: 'right' }}>{x.label}</p>
    </figure>
  )
}

function Key({ item: { color, mark = 'line' } }: { item: LegendItem }) {
  return (
    <svg width={20} height={10} aria-hidden>
      {mark === 'band' ? <rect width={20} height={10} fill={color} opacity={THEME.bandOpacity} />
        : mark === 'dot' ? <circle cx={10} cy={5} r={THEME.marker / 2} fill={color} />
          : <line x1={0} x2={20} y1={5} y2={5} stroke={color} strokeWidth={THEME.line.data} strokeDasharray={mark === 'dashed' ? '5 4' : mark === 'dotted' ? '2 4' : undefined} />}
    </svg>
  )
}
