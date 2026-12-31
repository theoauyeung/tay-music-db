'use client'

import { useMemo, useState } from 'react'
import { displayTitle, fullTitleHint } from '@/app/components/titles'
import { Picture } from '@/app/eras/Picture'
import type { Entry } from '@/data/hundred/collection'
import { found } from '@/data/hundred/find'
import s from './about.module.css'

/** The hundred, with a search and a list of artists to narrow it down. `artists`: whom each entry counts for, in the same order. */
export function Chart({ entries, artists }: { entries: Entry[]; artists: string[] }) {
  // One at a time: starting one ends the other, so they never contradict each other
  const [search, setSearch] = useState(''), [artist, setArtist] = useState('')
  const names = useMemo(() => {
    const songs = new Map<string, number>()
    for (const a of artists) songs.set(a, (songs.get(a) ?? 0) + 1)
    return [...songs].sort(([a], [b]) => a.localeCompare(b))
  }, [artists])
  const narrowed = artist !== '' || search.trim() !== ''
  const shown = entries.filter((e, i) => artist ? artists[i] === artist : found(search, e))
  const clear = () => { setSearch(''); setArtist('') }
  return (
    <>
      <div className={s.filters} role="search" aria-label="The definitive hundred">
        <input type="search" value={search} placeholder="Search a song or an artist" aria-label="Search a song or an artist" autoComplete="off" spellCheck={false}
          onChange={e => { setSearch(e.target.value); setArtist('') }} onKeyDown={e => { if (e.key === 'Escape') clear() }} />
        <select value={artist} aria-label="Artist" onChange={e => { setArtist(e.target.value); setSearch('') }}>
          <option value="">All artists</option>
          {names.map(([name, songs]) => <option key={name} value={name}>{name} ({songs})</option>)}
        </select>
      </div>
      <p className={s.found} aria-live="polite">
        {narrowed && <>{shown.length ? `${shown.length} of ${entries.length} songs` : `Nothing in the hundred matches “${search.trim()}”.`} <button type="button" onClick={clear}>Show all</button></>}
      </p>
      {shown.length > 0 && <ol className={s.chart}>{shown.map(e => <li key={e.id} value={e.rank}><Song entry={e} /></li>)}</ol>}
    </>
  )
}

function Song({ entry: e }: { entry: Entry }) {
  const row = <>
    <span className={s.rank}>{e.rank}</span>
    <Picture px={250} src={e.image} alt="" kind="album" size={52} />
    <span className={s.song}>
      <b title={fullTitleHint(e.title)}>{displayTitle(e.title)}</b>
      <small>{e.artist}<span className={s.inline}> · {e.album}</span></small>
    </span>
    <span className={s.album}>{e.album}</span>
  </>
  if (!e.note) return <div className={s.row}>{row}<span className={s.arrow} /></div>
  return (
    <details>
      <summary className={s.row}>
        {row}
        <svg className={s.arrow} viewBox="0 0 20 20" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
      </summary>
      <p className={s.note}>{e.note}</p>
    </details>
  )
}
