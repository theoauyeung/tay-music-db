'use client'

import { useEffect, useState } from 'react'
import type { Kind } from '@/analytics/site/lifetime/search'
import type { LifetimeArtist, LifetimeSong } from '@/analytics/site/lifetime/types'
import { num, plural } from '@/app/components/editorial'
import { displayTitle, fullTitleHint } from '@/app/components/titles'
import { Picture } from '@/app/eras/Picture'
import { credited, percent } from './format'
import { Movement } from './Movement'
import s from './lifetime.module.css'

type Row = LifetimeArtist | LifetimeSong
interface Found { query: string; total: number; rows: Row[] }

/** A ranked list that unfolds to a hundred, and searches everything below that. */
export function Chart({ kind, year, rows, total }: { kind: Kind; year: number; rows: Row[]; total: number }) {
  const [shown, setShown] = useState(10)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [failed, setFailed] = useState(false)
  const q = query.trim(), searching = q.length >= 2, one = kind.slice(0, -1)

  useEffect(() => {
    setFailed(false)
    if (!searching) return setFound(null)
    const stop = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/lifetime/${year}?${new URLSearchParams({ kind, q: q.toLowerCase() })}`, { signal: stop.signal })
        if (!res.ok) throw new Error(String(res.status))
        setFound({ query: q, ...await res.json() })
      } catch { if (!stop.signal.aborted) { setFound(null); setFailed(true) } }
    }, 250)
    return () => { clearTimeout(timer); stop.abort() }
  }, [q, searching, kind, year])

  const list = searching ? found?.rows ?? [] : rows.slice(0, shown)
  const status = !searching ? '' : failed ? 'The search did not work. Please try again.' : !found || found.query !== q ? 'Searching…'
    : found.total === 0 ? `No ${one} matches “${q}”.` : found.total > found.rows.length ? `The first ${found.rows.length} of ${num(found.total)} matches, by lifetime rank.` : `${plural(found.total, 'match', 'matches')}, by lifetime rank.`
  const steps = [10, 25, 50, 100].filter((n, i, all) => n <= rows.length || rows.length > (all[i - 1] ?? 0))

  return (
    <div className={s.ranking}>
      <div className={s.tools}>
        <div role="group" aria-label={`How many ${kind} to show`} className={s.steps}>
          {steps.map(n => <button key={n} type="button" aria-pressed={!searching && shown === n} onClick={() => { setQuery(''); setShown(n) }}>Top {n}</button>)}
        </div>
        <input type="search" value={query} maxLength={80} onChange={e => setQuery(e.target.value)} placeholder={`Search all ${num(total)} ${kind}`} aria-label={`Search all ${kind}`} />
      </div>
      <p role="status" className={searching ? s.found : s.hidden}>{status}</p>
      {list.length > 0 && <>
        <div className={s.columns} aria-hidden><span>{kind === 'artists' ? 'ATTRIBUTED PLAYS' : 'PLAYS'}</span><span>OF ALL PLAYS</span></div>
        <ol className={`${s.rows} ${kind === 'songs' ? s.songs : ''}`}>
          {list.map(r => {
            const song = 'title' in r
            return (
              <li key={r.key}>
                <span className={s.rank}><i>{num(r.rank)}</i><Movement rank={r.rank} was={r.was} /></span>
                <Picture px={250} src={r.image} alt={song ? r.title : r.name} kind={song ? 'album' : 'artist'} size={song ? 56 : 48} objectPosition={song ? 'center' : 'center 25%'} />
                <span className={s.name}>
                  <b title={song ? fullTitleHint(r.title) : undefined}>{song ? displayTitle(r.title) : r.name}</b>
                  {song && <small>{r.artist}</small>}
                </span>
                <strong>{song ? num(r.plays) : credited(r.plays)}<span className={s.hidden}>{song ? (r.plays === 1 ? ' play' : ' plays') : ' attributed plays'}</span></strong>
                <em>{percent(r.share)}</em>
              </li>
            )
          })}
        </ol>
      </>}
    </div>
  )
}
