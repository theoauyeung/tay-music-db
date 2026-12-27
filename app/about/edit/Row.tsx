'use client'

import { memo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { displayTitle, fullTitleHint } from '@/app/components/titles'
import { Picture } from '@/app/eras/Picture'
import { isYear, LONGEST_NOTE, type Draft, type Song } from '@/data/hundred/collection'
import { Finder } from './Finder'
import type { Change } from './history'
import s from './edit.module.css'

interface Props {
  entry: Draft
  rank: number
  count: number
  open: boolean
  dragged: boolean
  onOpen: (id: string | null) => void
  onChange: (c: Change) => void
  onMove: (id: string, to: number) => void
  onGrab: (id: string, e: PointerEvent<HTMLButtonElement>) => void
  taken: (song: Song, except: string) => string | null
  onExpired: () => void
  /** The year of the first release as looked up. */
  found: number | null
}

export const Row = memo(function Row({ entry: e, rank, count, open, dragged, onOpen, onChange, onMove, onGrab, taken, onExpired, found }: Props) {
  /** What is being typed in the rank field; null when it is not in use. */
  const [typed, setTyped] = useState<string | null>(null)
  const [year, setYear] = useState<string | null>(null)
  const [swapping, setSwapping] = useState(false)
  const name = `${e.title} by ${e.artist}`

  const settle = () => {
    if (typed !== null && /^\d+$/.test(typed)) onMove(e.id, Number(typed))
    setTyped(null)
  }
  const settleYear = () => {
    if (year === '') onChange({ do: 'year', id: e.id, year: null })
    else if (year !== null && isYear(Number(year))) onChange({ do: 'year', id: e.id, year: Number(year) === found ? null : Number(year) })
    setYear(null)
  }
  const byKey = (k: KeyboardEvent) => {
    if (k.key !== 'ArrowUp' && k.key !== 'ArrowDown') return
    k.preventDefault()
    onMove(e.id, rank + (k.key === 'ArrowUp' ? -1 : 1))
  }

  return (
    <li data-id={e.id} className={s.entry} data-dragged={dragged}>
      <div className={s.row}>
        <button type="button" className={s.handle} aria-label={`Move ${name}. Drag, or use the arrow keys.`} onPointerDown={p => onGrab(e.id, p)} onKeyDown={byKey}>
          <svg viewBox="0 0 20 20" aria-hidden><path d="M4 7h12M4 13h12" /></svg>
        </button>
        <input
          className={s.rank} inputMode="numeric" aria-label={`Rank of ${name}`} value={typed ?? rank} maxLength={3}
          onFocus={f => f.target.select()} onChange={c => setTyped(c.target.value.replace(/\D/g, ''))} onBlur={settle}
          onKeyDown={k => { if (k.key === 'Enter') settle(); if (k.key === 'Escape') setTyped(null) }}
        />
        <Picture px={250} src={e.image} alt="" kind="album" size={44} />
        <span className={s.text}>
          <b title={fullTitleHint(e.title)}>{displayTitle(e.title)}</b>
          <small>{e.artist} · {e.album}</small>
        </span>
        <button type="button" className={s.edit} aria-expanded={open} aria-label={`${e.note ? 'Edit' : 'Add'} the note and more for ${name}`} onClick={() => { onOpen(open ? null : e.id); setSwapping(false) }}>
          {open ? 'Close' : e.note ? 'Note' : 'Edit'}
        </button>
        <button type="button" className={s.remove} aria-label={`Remove ${name}`} title="Remove" onClick={() => onChange({ do: 'remove', id: e.id })}>
          <svg viewBox="0 0 20 20" aria-hidden><path d="m6 6 8 8M14 6l-8 8" /></svg>
        </button>
      </div>
      {open && (
        <div className={s.panel}>
          <label htmlFor={`note-${e.id}`} className={s.hint}>Why this song? Leave it empty to show no note.</label>
          <textarea id={`note-${e.id}`} rows={4} maxLength={LONGEST_NOTE} value={e.note ?? ''} onChange={c => onChange({ do: 'note', id: e.id, note: c.target.value })} onBlur={() => onChange({ do: 'pause' })} />
          <label className={s.year}>
            First released in
            <input inputMode="numeric" maxLength={4} value={year ?? e.year ?? ''} placeholder={found ? String(found) : 'unknown'}
              onChange={c => setYear(c.target.value.replace(/\D/g, ''))} onBlur={settleYear} onKeyDown={k => { if (k.key === 'Enter') settleYear() }} />
            <span>{e.year ? 'Set by you. Empty it to use the year that was looked up.' : found ? 'Looked up. Type another year if it is wrong.' : 'Looked up after publishing.'}</span>
          </label>
          <div className={s.actions}>
            <button type="button" className={s.quiet} disabled={rank === 1} onClick={() => onMove(e.id, 1)}>Move to the top</button>
            <button type="button" className={s.quiet} disabled={rank === count} onClick={() => onMove(e.id, count)}>Move to the end</button>
            <button type="button" className={s.quiet} aria-expanded={swapping} onClick={() => setSwapping(!swapping)}>Change album or version</button>
            <button type="button" className={s.quiet} onClick={() => onChange({ do: 'remove', id: e.id })}>Remove</button>
          </div>
          {swapping && <Finder label="Search for another version" start={`${displayTitle(e.title)} ${e.artist}`} verb="Use" state={song => taken(song, e.id)} onExpired={onExpired}
            onPick={song => { onChange({ do: 'replace', id: e.id, song }); setSwapping(false) }} />}
        </div>
      )}
    </li>
  )
})
