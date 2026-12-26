'use client'

import { useEffect, useRef, useState } from 'react'
import { familyName } from '@/analytics/site/eras/taxonomy'
import type { LifetimeGenre } from '@/analytics/site/lifetime/types'
import { GENRE_COLORS } from '@/app/eras/colors'
import { BACKGROUND, INK } from '@/app/research/theme'
import { credited, percent } from './format'
import { Movement } from './Movement'
import { squarify } from './treemap'
import s from './lifetime.module.css'

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
export const textOn = (fill: string) => (contrast(fill, BACKGROUND) >= contrast(fill, INK) ? BACKGROUND : INK)

/** Every genre family as a rectangle, and below it every figure. */
export function Fingerprint({ genres }: { genres: LifetimeGenre[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1120)
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, e.contentRect.width)))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  const height = width < 600 ? Math.round(width * 1.25) : Math.round(width * 0.44)
  // Largest first; what has no genre comes last whatever its size
  const tiles = squarify(genres.map(g => g.share), width, height), most = Math.max(...genres.map(g => g.share))
  return (
    <>
      <div ref={box} className={s.treemap} style={{ height }} role="img" aria-label={`Lifetime plays by genre: ${genres.map(g => `${familyName(g.id)} ${percent(g.share)}`).join(', ')}.`}>
        {genres.map((g, i) => {
          const t = tiles[i], fill = GENRE_COLORS[g.id], size = Math.min(30, Math.max(15, t.w / 9))
          // The longest word must fit; without room the tile goes unnamed, and the list below names it
          const roomy = t.h > 62 && t.w - 34 > Math.max(...familyName(g.id).split(' ').map(w => w.length)) * size * 0.56
          return (
            <div key={g.id} title={`${familyName(g.id)}: ${percent(g.share)}`} style={{ left: t.x, top: t.y, width: t.w, height: t.h, background: fill, color: textOn(fill) }}>
              {roomy && <><b style={{ fontSize: size }}>{familyName(g.id)}</b><span>{percent(g.share)}</span></>}
            </div>
          )
        })}
      </div>
      <div className={s.columns} aria-hidden><span>ATTRIBUTED PLAYS</span><span>OF ALL PLAYS</span></div>
      <ol className={`${s.rows} ${s.genres}`}>
        {genres.map(g => (
          <li key={g.id}>
            <span className={s.rank}><i>{g.rank ?? '–'}</i>{g.rank != null && <Movement rank={g.rank} was={g.was} />}</span>
            <span className={s.name}><b>{familyName(g.id)}</b></span>
            <span className={s.bar} aria-hidden><i style={{ width: `${g.share / most * 100}%`, background: GENRE_COLORS[g.id] }} /></span>
            <strong>{credited(g.plays)}<span className={s.hidden}> attributed plays</span></strong>
            <em>{percent(g.share)}</em>
          </li>
        ))}
      </ol>
    </>
  )
}
