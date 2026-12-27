'use client'

import { useEffect, useState } from 'react'
import { displayTitle } from '@/app/components/titles'
import { Picture } from '@/app/eras/Picture'
import type { Song } from '@/data/hundred/collection'
import { call, Failed, message } from './api'
import s from './edit.module.css'

export function SongLine({ song }: { song: Song }) {
  return <>
    <Picture px={250} src={song.image} alt="" kind="album" size={44} />
    <span className={s.text}><b>{displayTitle(song.title)}</b><small>{song.artist} · {song.album}</small></span>
  </>
}

/** Search for a song and pick it. `state`: why a song cannot be picked, if it cannot. */
export function Finder({ label, start = '', verb, state, onPick, onExpired }: {
  label: string; start?: string; verb: string; state: (song: Song) => string | null; onPick: (song: Song) => void; onExpired: () => void
}) {
  const [query, setQuery] = useState(start)
  const [found, setFound] = useState<{ q: string; songs: Song[] } | null>(null)
  const [error, setError] = useState('')
  const q = query.trim()

  useEffect(() => {
    setError('')
    if (q.length < 2) return setFound(null)
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      try { setFound({ q, songs: (await call<{ songs: Song[] }>(`search?${new URLSearchParams({ q })}`, undefined, { signal: stop.signal })).songs }) }
      catch (e) {
        if (stop.signal.aborted) return
        if (e instanceof Failed && e.status === 401) onExpired()
        setError(message(e))
      }
    }, 300)
    return () => { clearTimeout(timer); stop.abort() }
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  const waiting = q.length >= 2 && found?.q !== q && !error
  return (
    <div>
      <input className={s.search} type="search" value={query} maxLength={120} onChange={e => setQuery(e.target.value)} placeholder={label} aria-label={label} />
      <p role="status" className={s.status}>{error || (waiting ? 'Searching…' : found && q.length >= 2 && !found.songs.length ? `Nothing found for “${q}”.` : '')}</p>
      {found && q.length >= 2 && found.songs.length > 0 && (
        <ul className={s.found} data-old={waiting}>
          {found.songs.map((song, i) => {
            const why = state(song)
            return (
              <li key={i}>
                <SongLine song={song} />
                {why ? <span className={s.why}>{why}</span> : <button type="button" className={s.button} onClick={() => onPick(song)} aria-label={`${verb} ${song.title} by ${song.artist}, ${song.album}`}>{verb}</button>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
