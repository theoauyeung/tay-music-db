'use client'

import { useState } from 'react'
import type { Ranked } from '@/data/hundred/numbers'
import s from './numbers.module.css'

const SHOWN = 5

/** Every artist of the hundred by number of songs: the first five, and the rest below both charts on request. */
export function Artists({ ranking }: { ranking: Ranked[] }) {
  const [open, setOpen] = useState(false)
  const list = (of: Ranked[]) => of.map(a => <li key={a.name}><i>{a.rank}</i><span>{a.name}</span><b>{a.songs}<span className={s.hidden}> {a.songs === 1 ? 'song' : 'songs'}</span></b></li>)
  return (
    <>
      <div>
        <h3>Artists</h3>
        <ol className={s.artists}>{list(ranking.slice(0, SHOWN))}</ol>
        {ranking.length > SHOWN && <button type="button" className={s.all} aria-expanded={open} aria-controls="all-artists" onClick={() => setOpen(!open)}>{open ? 'Show fewer' : `Show all ${ranking.length} artists`}</button>}
      </div>
      {ranking.length > SHOWN && <ol id="all-artists" className={`${s.artists} ${s.rest}`} start={SHOWN + 1} aria-label="The other artists" hidden={!open}>{list(ranking.slice(SHOWN))}</ol>}
    </>
  )
}
