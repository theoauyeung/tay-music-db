'use client'

import { useEffect, useState } from 'react'
import { localDate } from '@/analytics/site/calendar'
import type { PeriodRotation, RotationItem, RotationLists } from '@/analytics/site/rotation-entries'
import type { StatsResponse } from '@/analytics/site/types'
import { Picture } from '@/app/eras/Picture'
import { fmtDay, INK, MUTED, PLACEHOLDER, plural, ROW, SectionHead, section, SERIF } from './editorial'
import { displayTitle, fullTitleHint } from './titles'

const FOLD = 6
/** One row of portraits. */
const ARTIST_FOLD = 3
const day = (d: string, year = false) => fmtDay(d, { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
/** "5 months", from 90 days up. */
const away = (days: number) => (days < 350 ? plural(Math.round(days / 30.4), 'month') : days < 548 ? 'a year' : plural(Math.round(days / 365), 'year'))

function More({ count, fold = FOLD, open, onClick }: { count: number; fold?: number; open: boolean; onClick: () => void }) {
  if (count <= fold) return null
  return <button type="button" onClick={onClick} style={{ background: 'none', border: 'none', padding: '14px 0 0', fontSize: 12, color: INK, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{open ? 'Show fewer' : `Show all ${count}`}</button>
}

function NewSongs({ songs }: { songs: RotationItem[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ul style={{ listStyle: 'none', paddingTop: 14, borderTop: `1px solid ${INK}`, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '18px 16px' }}>
        {songs.slice(0, open ? undefined : FOLD).map(x => (
          <li key={x.id} style={{ minWidth: 0 }}>
            <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', overflow: 'hidden', background: PLACEHOLDER }}>
              <Picture src={x.imageUrl} px={500} alt="" kind="album" sizes="(max-width: 768px) 33vw, 180px" />
            </div>
            <div className="clip" title={fullTitleHint(x.name) ?? x.name} style={{ fontFamily: SERIF, fontSize: 15, marginTop: 8 }}>{displayTitle(x.name)}</div>
            <div className="clip" title={x.artist} style={{ fontSize: 12, color: MUTED, marginTop: 1 }}>{x.artist}</div>
            <div style={{ fontSize: 12, marginTop: 3 }}>{plural(x.plays, 'play')} since {day(x.started)}</div>
          </li>
        ))}
      </ul>
      <More count={songs.length} open={open} onClick={() => setOpen(!open)} />
    </>
  )
}

function BackSongs({ songs }: { songs: RotationItem[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <ul style={{ listStyle: 'none', borderTop: `1px solid ${INK}` }}>
        {songs.slice(0, open ? undefined : FOLD).map(x => (
          <li key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', borderBottom: `1px solid ${ROW}` }}>
            <Picture src={x.imageUrl} px={250} alt="" kind="album" size={64} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="clip" title={fullTitleHint(x.name) ?? x.name} style={{ fontFamily: SERIF, fontSize: 18 }}>{displayTitle(x.name)}</div>
              <div className="clip" title={x.artist} style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{x.artist}</div>
            </div>
            <div style={{ textAlign: 'right', flex: 'none' }} title={`${x.awayDays} days without a play`}>
              <div style={{ fontFamily: SERIF, fontSize: 18 }}>{away(x.awayDays!)} away</div>
              <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{plural(x.plays, 'play')} since {day(x.started)}</div>
            </div>
          </li>
        ))}
      </ul>
      <More count={songs.length} open={open} onClick={() => setOpen(!open)} />
    </>
  )
}

/** Portraits under the songs. Nothing at all when no artist qualified. */
export function RotationArtists({ kind, artists }: { kind: keyof RotationLists; artists: RotationItem[] }) {
  const [open, setOpen] = useState(false)
  if (!artists.length) return null
  return (
    <div style={{ marginTop: 28 }}>
      <h3 style={{ fontFamily: SERIF, fontSize: 20, fontWeight: 400, lineHeight: 1.2, marginBottom: 10 }}>{kind === 'new' ? 'New artists' : 'Artists back after a break'}</h3>
      <ul style={{ listStyle: 'none', paddingTop: 14, borderTop: `1px solid ${ROW}`, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '18px 16px' }}>
        {artists.slice(0, open ? undefined : ARTIST_FOLD).map(a => (
          <li key={a.id} style={{ minWidth: 0 }}>
            <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 5', overflow: 'hidden', background: PLACEHOLDER }}>
              <Picture src={a.imageUrl} px={500} alt={a.name} kind="artist" sizes="(max-width: 768px) 33vw, 180px" objectPosition="center 25%" />
            </div>
            <div className="clip" title={a.name} style={{ fontFamily: SERIF, fontSize: 15, marginTop: 8 }}>{a.name}</div>
            {a.awayDays != null && <div title={`${a.awayDays} days without a play`} style={{ fontSize: 12, color: MUTED, marginTop: 1 }}>{away(a.awayDays)} away</div>}
            <div style={{ fontSize: 12, marginTop: 3 }}>{plural(a.plays, 'play')} since {day(a.started)}</div>
          </li>
        ))}
      </ul>
      <More count={artists.length} fold={ARTIST_FOLD} open={open} onClick={() => setOpen(!open)} />
    </div>
  )
}

const quiet = { fontSize: 14, lineHeight: 1.5, color: MUTED, paddingTop: 14, borderTop: `1px solid ${INK}` } as const

/** Songs and artists that became, or became again, a regular part of listening during this week or month. */
export function Rotation({ stats, unit }: { stats: StatsResponse; unit: 'week' | 'month' }) {
  const [data, setData] = useState<PeriodRotation | 'failed' | null>(null)
  const from = localDate(stats.period.start, stats.timezone), to = localDate(stats.period.end, stats.timezone)
  useEffect(() => {
    let current = true
    setData(null)
    fetch(`/api/rotation?from=${from}&to=${to}&unit=${unit}`).then(r => (r.ok ? r.json() : 'failed')).catch(() => 'failed').then(d => { if (current) setData(d) })
    return () => { current = false }
  }, [from, to, unit])

  const artists = (kind: keyof RotationLists) => data && data !== 'failed'
    && <RotationArtists key={`artists-${from}${unit}`} kind={kind} artists={data.artists[kind]} />
  const body = (kind: keyof RotationLists) => {
    if (!data) return <p style={quiet}>Loading…</p>
    if (data === 'failed') return <p style={quiet}>This list could not be loaded just now.</p>
    const songs = data.songs[kind]
    if (!songs.length) return <p style={quiet}>{kind === 'new' ? 'No new song has settled in' : 'No old favourite has come back'} {stats.period.isPartial && data.through <= to ? `so far this ${unit}` : `this ${unit}`}.</p>
    return kind === 'new' ? <NewSongs key={from + unit} songs={songs} /> : <BackSongs key={from + unit} songs={songs} />
  }

  return (
    <section style={{ ...section, display: 'flex', flexWrap: 'wrap', gap: '32px 48px' }}>
      <div style={{ flex: '1 1 440px', minWidth: 0 }}>
        <SectionHead title="New in Rotation"><span style={{ fontSize: 12, color: MUTED }}>First heard, then kept</span></SectionHead>
        {body('new')}{artists('new')}
      </div>
      <div style={{ flex: '1 1 440px', minWidth: 0 }}>
        <SectionHead title="Back in Rotation"><span style={{ fontSize: 12, color: MUTED }}>Returned after three months or more</span></SectionHead>
        {body('back')}{artists('back')}
      </div>
    </section>
  )
}
