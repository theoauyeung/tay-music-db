'use client'

import { useCallback, useEffect, useReducer, useRef, useState, type PointerEvent as Grab } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { displayTitle } from '@/app/components/titles'
import { MOST, recordingKey, sameRecording, toDraft, type Collection, type Draft, type Song } from '@/data/hundred/collection'
import type { Version } from '@/data/hundred/store'
import { call, Failed, message } from './api'
import { Finder } from './Finder'
import { addable, begin, reduce, sameList, type Change } from './history'
import { Importer } from './Importer'
import { LoginForm } from './LoginForm'
import { Row } from './Row'
import s from './edit.module.css'

/** Unpublished work is also kept in this browser, for a closed tab or an empty battery. */
const KEPT = 'tay-hundred-draft'
const when = (at: string) => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const LEAVE = 'You have changes that are not published yet. Leave anyway?'
/** How close to the edge of the screen, in pixels, a dragged song makes the list scroll. */
const EDGE = 110

export function Editor({ version, published, years }: { version: number; published: Draft[]; years: Record<string, number | null> }) {
  const router = useRouter()
  const [base, setBase] = useState({ version, list: published })
  const [h, change] = useReducer(reduce, published, begin)
  const [open, setOpen] = useState<string | null>(null)
  const [tool, setTool] = useState<'import' | 'versions' | null>(null)
  const [said, setSaid] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const [drag, setDrag] = useState<{ id: string; at: number; y: number } | null>(null)
  const rows = useRef<HTMLOListElement>(null)
  const loaded = useRef(false)
  const dirty = !sameList(h.list, base.list)
  const list = useRef(h.list)
  list.current = h.list

  // ─── Unpublished changes ──────────────────────────────────────────────────

  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as { version: number; list: Draft[] } | null
      if (kept && Array.isArray(kept.list) && !sameList(kept.list, published)) {
        change({ do: 'load', list: kept.list })
        setSaid(kept.version === version ? 'Your unpublished changes from last time are back. Undo returns to the published list.'
          : 'Your unpublished changes are back, but the list was published again since. Publishing would replace that; Undo returns to the published list.')
      }
    } catch { /* nothing usable was kept */ }
    loaded.current = true
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded.current) return
    const timer = setTimeout(() => {
      try { if (dirty) localStorage.setItem(KEPT, JSON.stringify({ version: base.version, list: h.list })); else localStorage.removeItem(KEPT) } catch { /* storage is off or full */ }
    }, 300)
    return () => clearTimeout(timer)
  }, [h.list, dirty, base.version])

  useEffect(() => {
    if (!dirty) return
    const closing = (e: BeforeUnloadEvent) => e.preventDefault()
    // Links inside the site do not close the page, so they are asked about here
    const leaving = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || confirm(LEAVE)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('beforeunload', closing)
    document.addEventListener('click', leaving, true)
    return () => { window.removeEventListener('beforeunload', closing); document.removeEventListener('click', leaving, true) }
  }, [dirty])

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      // In a text field these keys belong to the text
      if (!(e.metaKey || e.ctrlKey) || (e.target as Element).closest?.('input, textarea')) return
      const k = e.key.toLowerCase(), what = k === 'y' || (k === 'z' && e.shiftKey) ? 'redo' : k === 'z' ? 'undo' : null
      if (what) { e.preventDefault(); change({ do: what }) }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])

  // ─── Changing the list ────────────────────────────────────────────────────

  const edit = useCallback((c: Change) => {
    change(c)
    if (c.do === 'remove') { const gone = list.current.find(e => e.id === c.id); if (gone) setSaid(`Removed “${displayTitle(gone.title)}”. Undo brings it back.`) }
  }, [])
  const move = useCallback((id: string, to: number) => {
    const from = list.current.findIndex(e => e.id === id) + 1, at = Math.min(Math.max(to, 1), list.current.length)
    if (!from || at === from) return
    change({ do: 'move', id, to: at })
    setSaid(`Moved “${displayTitle(list.current[from - 1].title)}” from ${from} to ${at}.`)
    requestAnimationFrame(() => rows.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }, [])
  const add = useCallback((songs: Song[]) => {
    const { take, twice, over } = addable(list.current, songs)
    if (take.length) change({ do: 'add', songs: take, ids: take.map(() => crypto.randomUUID()) })
    const first = list.current.length + 1
    setSaid([
      take.length === 1 ? `Added “${displayTitle(take[0].title)}” at ${first}.` : take.length ? `Added ${take.length} songs, from ${first} to ${first + take.length - 1}.` : '',
      twice.length ? `${twice.length} already in the list.` : '', over.length ? `${over.length} left out: the list holds ${MOST}.` : '',
    ].filter(Boolean).join(' '))
  }, [])
  const taken = useCallback((song: Song, except?: string) => {
    const at = list.current.findIndex(e => e.id !== except && sameRecording(e, song))
    return at >= 0 ? `At ${at + 1}` : except === undefined && list.current.length >= MOST ? 'List full' : null
  }, [])
  const end = useCallback(() => setExpired(true), [])

  // ─── Dragging ─────────────────────────────────────────────────────────────

  const grab = useCallback((id: string, e: Grab<HTMLButtonElement>) => {
    if (e.button !== 0) return
    const handle = e.currentTarget, box = rows.current!
    let y = e.clientY, at = -1, frame = 0
    handle.setPointerCapture(e.pointerId)
    const place = () => {
      // Near the edge of the screen the list scrolls along, faster the closer it gets
      const up = Math.max(0, EDGE - y), down = Math.max(0, y - (innerHeight - EDGE))
      if (up || down) scrollBy(0, (down - up) / 6)
      const items = [...box.children] as HTMLElement[], top = box.getBoundingClientRect().top
      at = items.findIndex(i => { const r = i.getBoundingClientRect(); return y < r.top + r.height / 2 })
      if (at < 0) at = items.length
      const line = at < items.length ? items[at].getBoundingClientRect().top : items[items.length - 1].getBoundingClientRect().bottom
      setDrag(old => (old && old.at === at && old.y === line - top ? old : { id, at, y: line - top }))
      frame = requestAnimationFrame(place)
    }
    const follow = (p: PointerEvent) => { y = p.clientY; if (!frame) place() } // starts with the first movement, not with a tap
    const stop = (drop: boolean) => {
      cancelAnimationFrame(frame)
      handle.removeEventListener('pointermove', follow); handle.removeEventListener('pointerup', dropped); handle.removeEventListener('pointercancel', cancelled); window.removeEventListener('keydown', escape)
      setDrag(null)
      const from = list.current.findIndex(x => x.id === id)
      if (drop && at >= 0) move(id, at > from ? at : at + 1)
    }
    const dropped = () => stop(true), cancelled = () => stop(false), escape = (k: KeyboardEvent) => { if (k.key === 'Escape') stop(false) }
    handle.addEventListener('pointermove', follow); handle.addEventListener('pointerup', dropped); handle.addEventListener('pointercancel', cancelled); window.addEventListener('keydown', escape)
  }, [move])

  // ─── Publishing ───────────────────────────────────────────────────────────

  async function publish() {
    setBusy(true); setError(''); setSaid('')
    try {
      const next = await call<Collection>('collection', { base: base.version, entries: h.list })
      setBase({ version: next.version, list: next.entries.map(toDraft) })
      setSaid('Published. Visitors see this list from now on.')
    } catch (e) {
      if (e instanceof Failed && e.status === 401) setExpired(true)
      else if (e instanceof Failed && e.status === 409 && confirm('The list was published from another window in the meantime. Take that list as the starting point and keep your changes as an unpublished draft?')) {
        try {
          const { versions: [last] } = await call<{ versions: Version[] }>('collection')
          const other = await call<Collection>(`collection?version=${last.version}`)
          setBase({ version: other.version, list: other.entries.map(toDraft) })
          setSaid('Your draft is still here. Publishing now replaces the other list, which stays among the earlier versions.')
        } catch (e) { setError(message(e)) }
      } else setError(message(e))
    }
    setBusy(false)
  }
  async function logOut() {
    if (dirty && !confirm('You have changes that are not published yet. They stay in this browser. Log out?')) return
    try { await call('login', undefined, { method: 'DELETE' }); router.refresh() } catch (e) { setError(message(e)) }
  }

  if (expired) return <LoginForm onDone={() => { setExpired(false); setError('') }} />
  const full = h.list.length >= MOST
  return (
    <main className={s.editor}>
      <div className={s.bar}>
        <p><b>{h.list.length}</b> of {MOST}<span>{dirty ? 'Not published yet' : base.version ? 'Published' : 'Nothing published yet'}</span></p>
        <button type="button" className={s.icon} aria-label="Undo" title="Undo" disabled={!h.past.length} onClick={() => change({ do: 'undo' })}><svg viewBox="0 0 20 20" aria-hidden><path d="M7 4 3.5 7.5 7 11M4 7.5h7a4.5 4.5 0 0 1 0 9H8" /></svg></button>
        <button type="button" className={s.icon} aria-label="Redo" title="Redo" disabled={!h.future.length} onClick={() => change({ do: 'redo' })}><svg viewBox="0 0 20 20" aria-hidden><path d="m13 4 3.5 3.5L13 11M16 7.5H9a4.5 4.5 0 0 0 0 9h3" /></svg></button>
        <button type="button" className={s.primary} disabled={!dirty || busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish'}</button>
        <p role="status" className={s.said}>{said}</p>
        <p role="alert" className={s.error}>{error}</p>
      </div>

      <section className={s.tools}>
        <Finder label={full ? 'The list is full: remove a song first' : 'Add a song: search by title or artist'} verb="Add" state={song => taken(song)} onPick={song => add([song])} onExpired={end} />
        <div className={s.actions}>
          <button type="button" className={s.quiet} aria-expanded={tool === 'import'} onClick={() => setTool(tool === 'import' ? null : 'import')}>Import a list or playlist</button>
          <button type="button" className={s.quiet} aria-expanded={tool === 'versions'} onClick={() => setTool(tool === 'versions' ? null : 'versions')}>Earlier versions</button>
          <Link href="/about" className={s.quiet}>View the page</Link>
          <button type="button" className={s.quiet} onClick={logOut}>Log out</button>
        </div>
        {tool === 'import' && <div className={s.tool}><Importer list={h.list} onExpired={end} onAdd={songs => { add(songs); setTool(null) }} /></div>}
        {tool === 'versions' && <div className={s.tool}><Versions now={base.version} onExpired={end} onLoad={c => { change({ do: 'load', list: c.entries.map(toDraft) }); setTool(null); setSaid(`This is the list of ${when(c.published_at)}. Publish to bring it back, or undo.`) }} /></div>}
      </section>

      {h.list.length === 0 ? <p className={s.empty}>No songs yet. Search for one above, or import a list.</p> : (
        <div className={s.box}>
          <ol ref={rows} className={s.list}>
            {h.list.map((e, i) => <Row key={e.id} entry={e} rank={i + 1} count={h.list.length} open={open === e.id} dragged={drag?.id === e.id} onOpen={setOpen} onChange={edit} onMove={move} onGrab={grab} taken={taken} onExpired={end} found={years[recordingKey(e)] ?? null} />)}
          </ol>
          {drag && <div className={s.line} style={{ top: drag.y }} aria-hidden />}
        </div>
      )}
    </main>
  )
}

function Versions({ now, onLoad, onExpired }: { now: number; onLoad: (c: Collection) => void; onExpired: () => void }) {
  const [all, setAll] = useState<Version[] | null>(null)
  const [error, setError] = useState('')
  const failed = (e: unknown) => { if (e instanceof Failed && e.status === 401) onExpired(); setError(message(e)) }
  useEffect(() => { call<{ versions: Version[] }>('collection').then(x => setAll(x.versions), failed) }, [now]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <p role="status" className={s.hint}>{error || (!all ? 'Loading…' : all.length ? 'Loading one changes nothing for visitors until you publish it.' : 'Nothing has been published yet.')}</p>
      <ul className={s.versions}>
        {all?.map(v => (
          <li key={v.version}>
            <span>{when(v.published_at)}</span>
            {v.version === now ? <span className={s.why}>On the page now</span> : <button type="button" className={s.button} onClick={() => call<Collection>(`collection?version=${v.version}`).then(onLoad, failed)}>Load</button>}
          </li>
        ))}
      </ul>
    </div>
  )
}
