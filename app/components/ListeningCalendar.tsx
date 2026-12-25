'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Artwork } from './Artwork'
import type { CalendarBucket, ListeningCalendar as Calendar } from '@/analytics/site/types'
import { displayTitle, fullTitleHint } from './titles'

const INK = '#292923'
const MUTED = '#686860'
const FAINT = '#8A8A80'
const RULE = '#D8D5CC'
const ROW = '#E5E2D9'
const SERIF = 'var(--serif)'

const utc = (d: string) => new Date(`${d}T12:00:00Z`)
const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(utc(d))
const plays = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'play' : 'plays'}`

function cellLabel(b: CalendarBucket, unit: Calendar['unit']) {
  if (unit === 'day') return f(b.start, { weekday: 'short', day: 'numeric' })
  if (unit === 'month') return f(b.start, { month: 'short' })
  return b.start === b.end ? f(b.start, { day: 'numeric', month: 'short' }) : `${f(b.start, { day: 'numeric' })}–${f(b.end, { day: 'numeric', month: 'short' })}`
}

function panelTitle(b: CalendarBucket, unit: Calendar['unit']) {
  if (unit === 'day') return f(b.start, { weekday: 'long', day: 'numeric', month: 'long' })
  if (unit === 'month') return f(b.start, { month: 'long', year: 'numeric' })
  return b.start === b.end ? f(b.start, { day: 'numeric', month: 'long' }) : `${f(b.start, { day: 'numeric' })}–${f(b.end, { day: 'numeric', month: 'long' })}`
}

/** A week joins its month when it is over (upToLastWeek in analytics/site/periods.ts). */
const isWaiting = (b: CalendarBucket, unit: Calendar['unit']) => unit === 'week' && b.isCurrent

function stateNote(b: CalendarBucket, unit: Calendar['unit']) {
  if (isWaiting(b, unit)) return 'Added when the week is over'
  if (b.state === 'future') return 'Still to come'
  if (b.state === 'before-tracking') return 'Before tracking began'
  if (b.plays === 0) return 'No listening'
  return null
}

/** True with a mouse; false on touch screens, where a tap has to select first. */
export function useCanHover() {
  const [canHover, setCanHover] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    setCanHover(mq.matches)
    const on = () => setCanHover(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return canHover
}

export function ListeningCalendar({ calendar }: { calendar: Calendar }) {
  const router = useRouter()
  const { unit, buckets } = calendar
  const initial = () => {
    const current = buckets.findIndex(b => b.isCurrent && b.plays > 0)
    if (current >= 0) return current
    const best = buckets.reduce((bi, b, i) => (b.minutes > buckets[bi].minutes ? i : bi), 0)
    return best
  }
  const [active, setActive] = useState(initial)
  const canHover = useCanHover()
  useEffect(() => setActive(initial()), [calendar]) // eslint-disable-line react-hooks/exhaustive-deps

  const max = Math.max(...buckets.map(b => b.minutes), 1)
  const sel = buckets[active] ?? buckets[0]
  const href = (b: CalendarBucket) => (b.link ? `/${b.link.period}${b.link.offset ? `?offset=${b.link.offset}` : ''}` : null)
  const caption = unit === 'week' ? 'MINUTES BY WEEK' : unit === 'day' ? 'MINUTES BY DAY' : 'MINUTES BY MONTH'
  const openLabel = unit === 'week' ? 'Open this week' : 'Open this month'

  const choose = (i: number) => {
    const b = buckets[i]
    const target = href(b)
    // Desktop: hover already shows the summary, so a click opens the period.
    // Touch: first tap selects, the panel's link opens it.
    if (canHover && target && unit !== 'day') router.push(target)
    else setActive(i)
  }

  return (
    <section style={{ padding: '28px 0 32px', borderBottom: `1px solid ${RULE}` }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <h2 style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 400, lineHeight: 1.2 }}>The Listening Calendar</h2>
        <span style={{ fontSize: 11, letterSpacing: '0.12em', color: MUTED }}>{caption}</span>
      </div>

      <ol className={`cal-grid cal-${unit}`} style={{ listStyle: 'none', display: 'grid', gridTemplateColumns: `repeat(${buckets.length}, minmax(0, 1fr))`, borderTop: `1px solid ${INK}` }}>
        {buckets.map((b, i) => {
          const note = stateNote(b, unit)
          const isSel = i === active
          const waiting = isWaiting(b, unit)
          const dim = b.state !== 'active' || waiting
          return (
            <li key={b.key} style={{ minWidth: 0, borderRight: i < buckets.length - 1 ? `1px solid ${ROW}` : 'none' }}>
              <button type="button"
                aria-pressed={isSel}
                aria-label={`${panelTitle(b, unit)}: ${note ?? `${b.minutes} minutes, ${plays(b.plays)}`}`}
                onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => choose(i)}
                style={{
                  display: 'flex', flexDirection: 'column', width: '100%', minHeight: 152, padding: '10px 10px 0',
                  border: 'none', borderTop: `3px solid ${isSel ? INK : 'transparent'}`, marginTop: -2,
                  background: 'transparent', textAlign: 'left', cursor: 'pointer', color: dim ? FAINT : INK,
                }}>
                <span style={{ fontSize: 11, letterSpacing: '0.06em', color: dim ? FAINT : MUTED, whiteSpace: 'nowrap' }}>
                  {cellLabel(b, unit)}{b.isCurrent && <><span className="cal-dot"> · </span><span className="cal-now" style={{ color: INK }}>NOW</span></>}
                </span>
                {!dim ? (
                  <>
                    <span className="cal-num" style={{ fontFamily: SERIF, fontSize: 30, lineHeight: 1.1, marginTop: 6, color: b.plays ? INK : FAINT }}>{b.minutes.toLocaleString()}</span>
                    <span style={{ fontSize: 11, color: MUTED }}>min · {b.plays.toLocaleString()} {b.plays === 1 ? 'play' : 'plays'}</span>
                  </>
                ) : (
                  <span style={{ fontSize: 12, fontStyle: 'italic', fontFamily: SERIF, marginTop: 8, lineHeight: 1.3 }}>{waiting ? 'In progress' : b.state === 'future' ? 'To come' : 'Before tracking'}</span>
                )}
                <span aria-hidden style={{ marginTop: 'auto', height: 44, display: 'flex', alignItems: 'flex-end', paddingBottom: 0 }}>
                  <span style={{
                    width: '100%', display: 'block',
                    height: b.state !== 'active' ? 0 : Math.max(b.minutes ? 3 : 1, Math.round((b.minutes / max) * 44)),
                    background: b.minutes ? INK : RULE,
                  }} />
                </span>
              </button>
            </li>
          )
        })}
      </ol>

      {/* Summary of the hovered / selected bucket */}
      <div aria-live="polite" style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 40px', alignItems: 'flex-start', padding: '18px 0 0', borderTop: `1px solid ${INK}`, minHeight: 132 }}>
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <div style={{ fontFamily: SERIF, fontSize: 22, lineHeight: 1.2 }}>{panelTitle(sel, unit)}</div>
          {stateNote(sel, unit) && sel.plays === 0 ? (
            <div style={{ fontSize: 13, color: MUTED, marginTop: 6 }}>{stateNote(sel, unit)}</div>
          ) : (
            <>
              <div style={{ marginTop: 6 }}>
                <span style={{ fontFamily: SERIF, fontSize: 34 }}>{sel.minutes.toLocaleString()}</span>{' '}
                <span style={{ fontSize: 13, color: MUTED }}>minutes · {plays(sel.plays)}</span>
              </div>
              <div style={{ fontSize: 12, color: MUTED, marginTop: 4 }}>
                {sel.uniqueArtists.toLocaleString()} {sel.uniqueArtists === 1 ? 'artist' : 'artists'} · {sel.uniqueTracks.toLocaleString()} {sel.uniqueTracks === 1 ? 'track' : 'tracks'}
              </div>
            </>
          )}
          {href(sel) && unit !== 'day' && (
            <Link href={href(sel)!} style={{ display: 'inline-block', marginTop: 10, fontSize: 12, textDecoration: 'underline', textUnderlineOffset: 3, padding: '6px 0' }}>
              {openLabel} →
            </Link>
          )}
        </div>
        {sel.plays > 0 && (
          <dl style={{ flex: '3 1 520px', minWidth: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 18 }}>
            {sel.topArtist && (
              <Top label="TOP ARTIST" kind="artist" src={sel.topArtist.photoUrl} name={sel.topArtist.name} sub={plays(sel.topArtist.listens) + ` · ${sel.topArtist.minutes} min`} />
            )}
            {sel.topTrack && (
              <Top label="TOP SONG" kind="album" src={sel.topTrack.artworkUrl} name={displayTitle(sel.topTrack.trackName)} title={fullTitleHint(sel.topTrack.trackName)}
                sub={`${sel.topTrack.artistName} · ${plays(sel.topTrack.listens)}`} />
            )}
            {sel.topAlbum && (
              <Top label="TOP ALBUM" kind="album" src={sel.topAlbum.artworkUrl} name={sel.topAlbum.albumName}
                sub={`${sel.topAlbum.artistName} · ${plays(sel.topAlbum.listens)}`} />
            )}
          </dl>
        )}
      </div>
    </section>
  )
}

export function Top({ label, kind, src, name, sub, title }: { label: string; kind: 'artist' | 'album'; src: string | null; name: string; sub: string; title?: string }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', minWidth: 0 }}>
      <Artwork src={src} alt={kind === 'artist' ? name : `${name} artwork`} kind={kind} size={56} />
      <div style={{ minWidth: 0 }}>
        <dt style={{ fontSize: 10, letterSpacing: '0.12em', color: MUTED }}>{label}</dt>
        <dd className="clip" title={title ?? name} style={{ fontFamily: SERIF, fontSize: 16, marginTop: 2 }}>{name}</dd>
        <dd className="clip" title={sub} style={{ fontSize: 12, color: MUTED }}>{sub}</dd>
      </div>
    </div>
  )
}
