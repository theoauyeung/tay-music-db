'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Artwork } from '@/app/components/Artwork'
import { CAPTION, COLLECTION, type CollectionRecord } from './collection'
import { DURATION, advance, shuffle, skip, start, wrap } from './playback'
import { Vinyl } from './Vinyl'
import s from './home.module.css'

const COUNT = COLLECTION.length
const SWIPE = 40
/** How many covers to load before their turn. */
const AHEAD = 3

/** Records from the collection, one at a time. Runs only while it is on screen. */
export function VinylReveal() {
  const [show, setShow] = useState(() => start(COUNT))
  // The page is built ahead of time, so the records are shuffled once it opens. The rest counts places in this order.
  const [order, setOrder] = useState(() => COLLECTION.map((_, i) => i))
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [visible, setVisible] = useState(false)
  const [reduced, setReduced] = useState(false)
  const [ready, setReady] = useState<ReadonlySet<number>>(new Set())
  const isReady = useRef(ready)
  const stage = useRef<HTMLDivElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    setOrder(shuffle(COLLECTION.map(r => r.artist)))
    setStarted(true)
  }, [])

  // With reduced motion nothing moves by itself; the arrows still change the record.
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => { setReduced(query.matches); setPlaying(!query.matches) }
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [])

  useEffect(() => {
    let onScreen = false
    const update = () => setVisible(onScreen && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update() }, { threshold: 0.3 })
    observer.observe(stage.current!)
    document.addEventListener('visibilitychange', update)
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', update) }
  }, [])

  const onReady = useCallback((i: number) => setReady(old => old.has(i) ? old : new Set(old).add(i)), [])
  useEffect(() => { isReady.current = ready }, [ready])

  useEffect(() => {
    if (!started || !visible || (show.phase === 'open' && !playing)) return
    let timer: number
    const step = () => {
      // On a slow connection: no record before its cover is there, and none put away before the next cover is
      const waitFor = show.phase === 'enter' ? show.at : show.phase === 'open' ? show.next : null
      if (waitFor !== null && !isReady.current.has(waitFor)) { timer = window.setTimeout(step, 150); return }
      setShow(p => advance(p, COUNT))
    }
    timer = window.setTimeout(step, reduced && show.phase !== 'open' ? 0 : DURATION[show.phase])
    return () => window.clearTimeout(timer)
  }, [show, started, playing, visible, reduced])

  // The cover on show loads first, then the ones just after it; the rest wait for their turn
  const wanted = (i: number) => started && (i === show.at || ready.has(i)
    || (ready.has(show.at) && (i === show.next || wrap(i - show.at, COUNT) <= AHEAD)))

  const move = (by: 1 | -1) => setShow(p => skip(p, by, COUNT))
  const current = COLLECTION[order[show.at]]

  return (
    <section className={s.reveal} style={{ backgroundColor: started ? current.wash : undefined }} aria-label={CAPTION}>
      <p className={s.caption}>{CAPTION}</p>
      <div
        ref={stage}
        className={s.stage}
        data-turning={visible && playing}
        data-back={show.direction === -1}
        onPointerDown={e => { touch.current = { x: e.clientX, y: e.clientY } }}
        onPointerCancel={() => { touch.current = null }}
        onPointerUp={e => {
          const from = touch.current
          touch.current = null
          if (!from) return
          const dx = e.clientX - from.x
          if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(e.clientY - from.y)) move(dx < 0 ? 1 : -1)
        }}
      >
        {order.map((id, i) => {
          const record = COLLECTION[id]
          const phase = !started ? 'idle' : i === show.at ? show.phase : i === show.leaving ? 'leave' : 'idle'
          return (
            <div key={record.cover} className={s.record} data-record={id} data-phase={phase} aria-hidden={i !== show.at}>
              <div className={s.pair}>
                <Vinyl record={record} />
                <div className={s.sleeve} style={record.blur ? { backgroundImage: `url(${record.blur})` } : undefined}>
                  {wanted(i) && <Cover record={record} onReady={() => onReady(i)} />}
                </div>
              </div>
              <div className={s.words}>
                <h2>{record.title}</h2>
                <p>{record.artist}<span aria-hidden> · </span><span>{record.year}</span></p>
              </div>
            </div>
          )
        })}
      </div>
      {/* Read out only when the visitor is choosing, not every few seconds */}
      <p className={s.hidden} aria-live={playing ? 'off' : 'polite'}>{started && `${current.title}, ${current.artist}, ${current.year}`}</p>
      <div className={s.controls}>
        <button type="button" onClick={() => move(-1)} aria-label="Previous record">
          <svg viewBox="0 0 20 20" aria-hidden><path d="M12 4 6 10l6 6" /></svg>
        </button>
        <button type="button" onClick={() => setPlaying(p => !p)} aria-label={playing ? 'Pause' : 'Play'}>
          <svg viewBox="0 0 20 20" aria-hidden>{playing ? <path d="M7.5 5v10M12.5 5v10" /> : <path d="M7 4.5 15 10l-8 5.5z" />}</svg>
        </button>
        <button type="button" onClick={() => move(1)} aria-label="Next record">
          <svg viewBox="0 0 20 20" aria-hidden><path d="m8 4 6 6-6 6" /></svg>
        </button>
      </div>
    </section>
  )
}

/** Fades in once the whole image is there, over the blurred copy. */
function Cover({ record, onReady }: { record: CollectionRecord; onReady: () => void }) {
  const [shown, setShown] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const done = () => { setShown(true); onReady() }

  // A cover already in the browser's cache can be complete before anyone listens for it
  useEffect(() => { if (box.current?.querySelector('img')?.complete) done() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={box} className={s.art} data-shown={shown} onLoadCapture={done} onErrorCapture={done} style={record.zoom ? { transform: `scale(${record.zoom})` } : undefined}>
      <Artwork src={record.cover} alt={`Cover of ${record.title} by ${record.artist}`} kind="album" objectPosition={record.keep} direct />
    </div>
  )
}
