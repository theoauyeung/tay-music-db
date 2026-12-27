'use client'

import { useRef, useState } from 'react'
import { MOST, type Draft, type Song } from '@/data/hundred/collection'
import { parseList, spotifyLink, type Line } from '@/data/hundred/parse'
import { call, Failed, message } from './api'
import { SongLine } from './Finder'
import { addable } from './history'
import s from './edit.module.css'

interface Match { status: 'sure' | 'choose' | 'none'; songs: Song[] }
interface Item { line: Line; match: Match | null; /** Null: left out. Undefined: not decided. */ pick: number | null | undefined }
const BATCH = 5
const LINES = 200

/** Paste a list or a playlist link, look over what was found, then add it all in one step. */
export function Importer({ list, onAdd, onExpired }: { list: Draft[]; onAdd: (songs: Song[]) => void; onExpired: () => void }) {
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const run = useRef(0)

  async function look(todo: Item[], mine: number) {
    setBusy(true)
    setError('')
    const open = todo.map((x, i) => (x.match ? -1 : i)).filter(i => i >= 0)
    const groups = Array.from({ length: Math.ceil(open.length / BATCH) }, (_, g) => open.slice(g * BATCH, (g + 1) * BATCH))
    try {
      // One group after another: the catalogues refuse to answer when asked too fast
      for (const g of groups) {
        const { matches } = await call<{ matches: Match[] }>('match', { lines: g.map(i => todo[i].line) })
        if (run.current !== mine) return
        setItems(old => old!.map((x, i) => { const at = g.indexOf(i); return at < 0 ? x : { ...x, match: matches[at], pick: matches[at].status === 'sure' ? 0 : matches[at].status === 'none' ? null : undefined } }))
      }
    } catch (e) {
      if (run.current !== mine) return
      if (e instanceof Failed && e.status === 401) onExpired()
      setError(message(e))
    }
    if (run.current === mine) setBusy(false)
  }

  async function begin() {
    const mine = ++run.current
    setBusy(true); setError(''); setNote('')
    try {
      const link = spotifyLink(text)
      let lines: Line[]
      if (link?.kind === 'playlist') {
        const list = await call<{ name: string; lines: Line[] }>('playlist', { id: link.id })
        lines = list.lines
        setNote(`From the playlist “${list.name}”.${lines.length >= 100 ? ' Spotify shows the first 100 songs of a playlist.' : ''}`)
      } else lines = parseList(text)
      if (run.current !== mine) return
      if (lines.length > LINES) setNote(`Only the first ${LINES} lines are read.`)
      const todo = lines.slice(0, LINES).map(line => ({ line, match: null, pick: undefined }))
      setItems(todo)
      await look(todo, mine)
    } catch (e) {
      if (e instanceof Failed && e.status === 401) onExpired()
      setError(message(e)); setBusy(false)
    }
  }
  const stop = () => { run.current++; setItems(null); setBusy(false); setError(''); setNote('') }
  const pick = (i: number, p: number | null) => setItems(old => old!.map((x, n) => (n === i ? { ...x, pick: p } : x)))

  if (!items) return (
    <div>
      <label className={s.hint} htmlFor="paste">One song per line, best first, such as “Supersonic – Oasis”. Or a link to a public Spotify playlist.</label>
      <textarea id="paste" className={s.paste} rows={7} value={text} onChange={e => setText(e.target.value)} />
      <p role="alert" className={s.error}>{error}</p>
      <button type="button" className={s.button} disabled={busy || !text.trim()} onClick={begin}>{busy ? 'Reading…' : 'Find these songs'}</button>
    </div>
  )

  const done = items.filter(x => x.match).length
  const chosen = items.flatMap(x => (x.match && typeof x.pick === 'number' ? [x.match.songs[x.pick]] : []))
  const { take, twice, over } = addable(list, chosen)
  const open = items.filter(x => x.match && x.pick === undefined).length
  const lost = items.filter(x => x.match?.status === 'none').length
  // What needs a decision comes first; the ranking keeps the order of the pasted list
  const shown = items.map((x, i) => ({ x, i }))
  const groups: Array<[string, typeof shown]> = [
    ['Please choose', shown.filter(({ x }) => x.match?.status === 'choose')],
    ['Not found', shown.filter(({ x }) => x.match?.status === 'none')],
    ['Found', shown.filter(({ x }) => x.match?.status === 'sure')],
  ]
  return (
    <div>
      <p role="status" className={s.hint}>
        {note} {busy ? `Looking up ${done} of ${items.length}…` : `${done} of ${items.length} looked up.`}
        {open > 0 && ` ${open} to choose.`}{lost > 0 && ` ${lost} not found; search for ${lost === 1 ? 'it' : 'them'} by hand.`}
        {twice.length > 0 && ` ${twice.length} already in the list.`}{over.length > 0 && ` ${over.length} beyond the limit of ${MOST}.`}
      </p>
      <p role="alert" className={s.error}>{error} {error && <button type="button" className={s.quiet} onClick={() => look(items, ++run.current)}>Continue</button>}</p>
      {groups.map(([name, rows]) => rows.length > 0 && (
        <details key={name} open={name !== 'Found'} className={s.group}>
          <summary>{name} · {rows.length}</summary>
          <ol>
            {rows.map(({ x, i }) => (
              <li key={i}>
                <p className={s.asked}><i>{i + 1}</i>{x.line.text}</p>
                {x.match!.songs.length > 0 && (
                  <fieldset>
                    <legend className={s.hidden}>Which song is “{x.line.text}”?</legend>
                    {x.match!.songs.map((song, n) => (
                      <label key={n} className={s.option}><input type="radio" name={`line-${i}`} checked={x.pick === n} onChange={() => pick(i, n)} /><SongLine song={song} /></label>
                    ))}
                    <label className={s.option}><input type="radio" name={`line-${i}`} checked={x.pick === null} onChange={() => pick(i, null)} /><span className={s.text}>Leave it out</span></label>
                  </fieldset>
                )}
              </li>
            ))}
          </ol>
        </details>
      ))}
      <div className={s.actions}>
        <button type="button" className={s.primary} disabled={busy || open > 0 || !take.length} onClick={() => { onAdd(chosen); setText(''); stop() }}>
          {open > 0 ? `Choose ${open} more` : `Add ${take.length} ${take.length === 1 ? 'song' : 'songs'}`}
        </button>
        <button type="button" className={s.quiet} onClick={stop}>Cancel</button>
      </div>
    </div>
  )
}
