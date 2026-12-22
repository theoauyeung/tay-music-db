'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AnnualEdition, AnnualMonth } from '@/analytics/site/annual/load'
import { Artwork } from '@/app/components/Artwork'
import { fmtDay, num, plural, SectionHead, SERIF } from '@/app/components/editorial'
import { Top, useCanHover } from '@/app/components/ListeningCalendar'
import { displayTitle, fullTitleHint } from '@/app/components/titles'
import s from './yearly.module.css'

const monthName = (m: { start: string }) => fmtDay(m.start, { month: 'long' })
const href = (m: AnnualMonth) => (m.link ? `/${m.link.period}${m.link.offset ? `?offset=${m.link.offset}` : ''}` : null)

/** Why a month has no figures, or how far to trust the ones it has. */
export function monthNote(m: AnnualMonth): string | null {
  if (m.status === 'future') return 'Still to come'
  if (m.status === 'untracked') return 'Before tracking began'
  if (m.status === 'no-data') return 'Waiting for the first sync'
  if (m.plays === 0) return m.partial ? 'Nothing recorded; only partly tracked' : m.status === 'current' ? 'Nothing played yet' : 'A month without music'
  return m.partial ? 'Only partly tracked' : null
}

export function TwelveMonths({ months, comparison }: { months: AnnualMonth[]; comparison: AnnualEdition['comparison'] }) {
  const router = useRouter()
  const canHover = useCanHover()
  const [active, setActive] = useState(() => {
    const now = months.findIndex(m => m.status === 'current' && m.plays > 0)
    if (now >= 0) return now
    return months.reduce((best, m, i) => (m.minutes > months[best].minutes ? i : best), 0)
  })
  const [touched, setTouched] = useState(false)
  const max = Math.max(...months.map(m => m.minutes), 1)
  const sel = months[active]

  // With a mouse the hover has shown the summary, so a click opens the month.
  // On touch the first tap selects, and the summary's link opens it.
  const choose = (i: number) => {
    const to = href(months[i])
    if (canHover && to) router.push(to)
    else { setActive(i); setTouched(true) }
  }

  return (
    <section className={s.section}>
      <SectionHead title="Twelve Months in Music" />
      {comparison && <Comparison {...comparison} />}
      <div className={s.months}>
        <ol className={s.grid}>
          {months.map((m, i) => (
            <li key={m.key}>
              {m.status === 'future' ? (
                <div className={s.ahead}>
                  <div className={s.cover}><span aria-hidden>{String(i + 1).padStart(2, '0')}</span></div>
                  <div className={s.monthName}>{monthName(m)}<span className={s.srOnly}>: still to come</span></div>
                </div>
              ) : (
                <button type="button" className={s.month} aria-pressed={i === active} onClick={() => choose(i)}
                  onMouseEnter={() => canHover && setActive(i)} onFocus={() => setActive(i)}
                  aria-label={`${monthName(m)}: ${[m.plays ? `${num(m.minutes)} minutes, ${plural(m.plays, 'play')}` : null, m.status === 'current' ? 'in progress' : null, monthNote(m)].filter(Boolean).join(', ')}`}>
                  <span className={s.cover} data-empty={!m.topAlbum || undefined}>
                    {m.topAlbum
                      ? <Artwork src={m.topAlbum.artworkUrl} alt={`${m.topAlbum.albumName} cover`} kind="album" sizes="(max-width: 720px) 45vw, 210px" />
                      : <em>{monthNote(m)}</em>}
                  </span>
                  <span className={s.monthName}>{monthName(m)}{m.status === 'current' && <small>IN PROGRESS</small>}{m.partial && m.status !== 'current' && <small>PARTIAL</small>}</span>
                  <span className={s.monthMinutes}>{m.plays || m.status === 'complete' && !m.partial ? `${num(m.minutes)} min` : '—'}</span>
                  <span className={s.volume} aria-hidden><i style={{ width: `${m.minutes / max * 100}%` }} /></span>
                </button>
              )}
            </li>
          ))}
        </ol>

        <div className={s.panel} data-touched={touched || undefined} aria-live="polite">
          <div className={s.panelTitle}>{monthName(sel)}</div>
          {monthNote(sel) && <p className={s.note}>{monthNote(sel)}</p>}
          {sel.plays > 0 && (
            <>
              <div><span style={{ fontFamily: SERIF, fontSize: 34 }}>{num(sel.minutes)}</span> <span className={s.note}>minutes · {plural(sel.plays, 'play')}</span></div>
              <p className={s.note}>{plural(sel.uniqueArtists, 'artist')} · {plural(sel.uniqueTracks, 'track')} · {plural(sel.uniqueAlbums, 'album')}</p>
              <dl className={s.tops}>
                {sel.topArtist && <Top label="TOP ARTIST" kind="artist" src={sel.topArtist.photoUrl} name={sel.topArtist.name} sub={`${plural(sel.topArtist.listens, 'play')} · ${num(sel.topArtist.minutes)} min`} />}
                {sel.topTrack && <Top label="TOP SONG" kind="album" src={sel.topTrack.artworkUrl} name={displayTitle(sel.topTrack.trackName)} title={fullTitleHint(sel.topTrack.trackName)} sub={`${sel.topTrack.artistName} · ${plural(sel.topTrack.listens, 'play')}`} />}
                {sel.topAlbum && <Top label="TOP ALBUM" kind="album" src={sel.topAlbum.artworkUrl} name={sel.topAlbum.albumName} sub={`${sel.topAlbum.artistName} · ${plural(sel.topAlbum.listens, 'play')}`} />}
              </dl>
            </>
          )}
          {href(sel) && <Link href={href(sel)!} className={s.link}>Open {monthName(sel)} →</Link>}
        </div>
      </div>
    </section>
  )
}

/** Months differ in length, so they are compared by the day. */
function Comparison({ previous, latest }: NonNullable<AnnualEdition['comparison']>) {
  const diff = previous.minutesPerDay ? Math.round((latest.minutesPerDay / previous.minutesPerDay - 1) * 100) : null
  const change = diff == null ? null : diff === 0 ? `about the same as ${monthName(previous)}` : `${Math.abs(diff)}% ${diff > 0 ? 'more' : 'less'} than ${monthName(previous)}`
  return (
    <p className={s.comparison}>
      {monthName(latest)} averaged {num(latest.minutesPerDay)} minutes a day{change && `, ${change}`}: {latest.playsPerDay} plays a day against {previous.playsPerDay}.
    </p>
  )
}
