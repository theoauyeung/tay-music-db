'use client'

// The pieces shared by the weekly, monthly and yearly pages. The approved
// editorial design ("The Monthly Edit" mockup, 2026-12-17); see docs/DESIGN.md.

import type { CSSProperties, ReactNode } from 'react'
import { Artwork } from './Artwork'
import { displayTitle, fullTitleHint } from './titles'
import type { StatsOverview, StatsResponse, TopAlbum, TopArtist, TopTrack } from '@/analytics/site/types'

export type Metric = 'plays' | 'minutes'

export const INK = '#292923'
export const IVORY = '#F7F5EF'
export const MUTED = '#686860'
export const BODY = '#3E3E38'
export const RULE = '#D8D5CC'
export const ROW = '#E5E2D9'
export const PLACEHOLDER = '#E8E5DF'
export const SERIF = 'var(--serif)'

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

// ─── Formatting ────────────────────────────────────────────────────────────────

/** The same on the server and in the browser, whatever its language. */
export const num = (n: number) => n.toLocaleString('en-US')

export function fmt(iso: string | number, tz: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: tz }).format(new Date(iso))
}

/** 'YYYY-MM-DD' calendar dates from the API (already in the archive timezone). */
export function fmtDay(day: string, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`))
}

/** "3–9 Mar", or "28 Feb – 9 Mar" across months. */
export function fmtSpan(start: string, end: string) {
  const short = { day: 'numeric', month: 'short' } as const
  return start.slice(0, 7) === end.slice(0, 7) ? `${fmtDay(start, { day: 'numeric' })}–${fmtDay(end, short)}` : `${fmtDay(start, short)} – ${fmtDay(end, short)}`
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

export function minutes(m: number | null) {
  return m == null ? '—' : m.toLocaleString('en-US')
}

export function words(n: number) {
  return n <= 10 ? NUMBER_WORDS[n] : n.toLocaleString('en-US')
}

export function capitalise(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function timezoneName(tz: string) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longGeneric' })
      .formatToParts(new Date()).find(p => p.type === 'timeZoneName')
    return part?.value ?? tz
  } catch {
    return tz
  }
}

export function hourName(h: number) {
  return h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`
}

const sameArtist = (credit: string, name: string) =>
  credit.toLowerCase().split(/,\s*|\s+&\s+|\s+feat\.?\s+/).includes(name.toLowerCase())

/** One or two sentences about the No. 1 artist, built only from this period's rankings. */
export function leadNote(artist: TopArtist, stats: StatsResponse): string {
  const albums = new Map<string, TopAlbum>()
  for (const a of [...stats.rankings.albums.minutes, ...stats.rankings.albums.plays]) {
    if (sameArtist(a.artistName, artist.name) && !albums.has(a.albumName)) albums.set(a.albumName, a)
  }
  const top = [...albums.values()].sort((a, b) => (b.estimatedMinutes ?? 0) - (a.estimatedMinutes ?? 0)).slice(0, 2)
  const track = [...stats.rankings.tracks.plays, ...stats.rankings.tracks.minutes]
    .filter(t => sameArtist(t.artistName, artist.name))
    .sort((a, b) => b.listens - a.listens)[0]

  const sentences: string[] = []
  const m = (a: TopAlbum) => a.estimatedMinutes != null ? ` (${a.estimatedMinutes} min)` : ''
  if (top.length === 2) {
    sentences.push(`${capitalise(words(artist.listens))} ${artist.listens === 1 ? 'play' : 'plays'} across ${top[0].albumName}${m(top[0])} and ${top[1].albumName}${m(top[1])}.`)
  } else if (top.length === 1) {
    sentences.push(`Mostly from ${top[0].albumName}${m(top[0])}.`)
  }
  if (track && track.listens >= 2) {
    sentences.push(`${displayTitle(track.trackName)} was played ${words(track.listens)} times.`)
  }
  return sentences.join(' ')
}

export const artistFigure = (a: TopArtist, metric: Metric) => (metric === 'plays' ? num(a.listens) : minutes(a.estimatedMinutes))
export const artistSecond = (a: TopArtist, metric: Metric) => (metric === 'plays' ? `${minutes(a.estimatedMinutes)} min` : plural(a.listens, 'play'))
/** Artists rank by weighted credit; the figures shown as plays are actual plays. */
export const artistHint = (a: TopArtist) => `${a.name}: ${plural(a.primaryListens, 'play')} as a main artist${a.featuredListens ? `, ${a.featuredListens} as a guest` : ''}. Ranking score ${a.weightedStreams}.`
const playsAndMinutes = (x: TopArtist | TopAlbum, metric: Metric) => (metric === 'plays'
  ? `${plural(x.listens, 'play')} · ${minutes(x.estimatedMinutes)} min`
  : `${minutes(x.estimatedMinutes)} min · ${plural(x.listens, 'play')}`)
const artistLine = playsAndMinutes, albumLine = playsAndMinutes

// ─── Small pieces ──────────────────────────────────────────────────────────────

export function MetricToggle({ label, value, onChange }: { label: string; value: Metric; onChange: (m: Metric) => void }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', fontSize: 12, border: `1px solid ${RULE}` }}>
      {(['plays', 'minutes'] as const).map(m => (
        <button key={m} type="button" aria-pressed={value === m} onClick={() => onChange(m)} style={{
          border: 'none', padding: '0 14px', minHeight: 32, fontSize: 12, cursor: 'pointer',
          background: value === m ? INK : 'transparent', color: value === m ? IVORY : INK,
        }}>
          {m === 'plays' ? 'Plays' : 'Minutes'}
        </button>
      ))}
    </div>
  )
}

export function SectionHead({ title, children, size = 30 }: { title: string; children?: ReactNode; size?: number }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
      <h2 style={{ fontFamily: SERIF, fontSize: size, fontWeight: 400, lineHeight: 1.2 }}>{title}</h2>
      {children}
    </div>
  )
}

export const label: CSSProperties = { fontSize: 11, letterSpacing: '0.12em', color: MUTED }
export const section: CSSProperties = { padding: '28px 0 32px', borderBottom: `1px solid ${RULE}` }

export function Bars({ values, gap, aria, labels }: { values: number[]; gap: number; aria: string; labels: ReactNode }) {
  const max = Math.max(...values, 1)
  return (
    <>
      <div role="img" aria-label={aria} style={{ display: 'flex', alignItems: 'flex-end', gap, height: 96, borderBottom: `1px solid ${INK}` }}>
        {values.map((v, i) => (
          <div key={i} style={{ flex: 1, background: INK, height: Math.max(v ? 3 : 1, Math.round((v / max) * 92)) }} />
        ))}
      </div>
      {labels}
    </>
  )
}

// ─── Rankings ──────────────────────────────────────────────────────────────────

/** Numbers two and three, beside the lead artist. */
export function RunnersUp({ artists, metric }: { artists: TopArtist[]; metric: Metric }) {
  return (
    <div style={{ borderTop: `1px solid ${RULE}`, marginTop: 20, paddingTop: 16, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 18 }}>
      {artists.map(r => (
        <div key={r.name} style={{ minWidth: 0 }}>
          <div style={{ position: 'relative', width: '100%', aspectRatio: '4 / 3', overflow: 'hidden', background: PLACEHOLDER }}>
            <Artwork src={r.photoUrl} alt={r.name} kind="artist" sizes="(max-width: 768px) 50vw, 220px" objectPosition="center 25%" />
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginTop: 8 }}>
            <span style={{ fontFamily: SERIF, fontSize: 15, color: MUTED }}>{r.rank}</span>
            <span className="clip" title={artistHint(r)} style={{ fontFamily: SERIF, fontSize: 19 }}>{r.name}</span>
          </div>
          <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{artistLine(r, metric)}</div>
        </div>
      ))}
    </div>
  )
}

export function ArtistRows({ artists, metric }: { artists: TopArtist[]; metric: Metric }) {
  return (
    <ol style={{ listStyle: 'none', marginTop: 22, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', columnGap: 36, borderTop: `1px solid ${RULE}` }}>
      {artists.map(a => (
        <li key={a.name} style={{ display: 'flex', alignItems: 'baseline', gap: 12, padding: '9px 0', borderBottom: `1px solid ${ROW}`, fontSize: 14 }}>
          <span style={{ fontFamily: SERIF, color: MUTED, width: 20 }}>{a.rank}</span>
          <span className="clip" title={artistHint(a)} style={{ flex: 1 }}>{a.name}</span>
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{artistFigure(a, metric)}</span>
          <span style={{ fontSize: 12, color: MUTED, width: 64, textAlign: 'right' }}>{artistSecond(a, metric)}</span>
        </li>
      ))}
    </ol>
  )
}

/** `direct`: the covers are already small, so the image optimizer is skipped. */
export function TrackList({ tracks, direct }: { tracks: TopTrack[]; direct?: boolean }) {
  return (
    <ol style={{ listStyle: 'none', borderTop: `1px solid ${INK}` }}>
      {tracks.map((t: TopTrack) => (
        <li key={`${t.trackName}|${t.artistName}`} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 0', borderBottom: `1px solid ${ROW}` }}>
          <span style={{ fontFamily: SERIF, color: MUTED, width: 18, fontSize: 15 }}>{t.rank}</span>
          <Artwork src={t.artworkUrl} alt="" kind="album" size={44} direct={direct} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="clip" title={fullTitleHint(t.trackName)} style={{ fontFamily: SERIF, fontSize: 17 }}>{displayTitle(t.trackName)}</div>
            <div className="clip" title={t.artistName} style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>{t.artistName}</div>
          </div>
          <div style={{ textAlign: 'right', flex: 'none' }}>
            <div><span style={{ fontFamily: SERIF, fontSize: 24 }}>{t.listens}</span> <span style={{ fontSize: 11, color: MUTED }}>{t.listens === 1 ? 'play' : 'plays'}</span></div>
            <div style={{ fontSize: 11, color: MUTED }}>{minutes(t.estimatedMinutes)} min</div>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function AlbumGrid({ albums, metric }: { albums: TopAlbum[]; metric: Metric }) {
  return (
    <ol style={{ listStyle: 'none', paddingTop: 14, borderTop: `1px solid ${INK}`, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '18px 16px' }}>
      {albums.map(a => (
        <li key={`${a.albumName}|${a.artistName}`} style={{ minWidth: 0 }}>
          <div style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1', overflow: 'hidden', background: PLACEHOLDER }}>
            <Artwork src={a.artworkUrl} alt={`${a.albumName} cover`} kind="album" sizes="(max-width: 768px) 33vw, 180px" />
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', marginTop: 8 }}>
            <span style={{ fontFamily: SERIF, fontSize: 13, color: MUTED }}>{a.rank}</span>
            <span className="clip" title={a.albumName} style={{ fontFamily: SERIF, fontSize: 15 }}>{a.albumName}</span>
          </div>
          <div className="clip" title={a.artistName} style={{ fontSize: 12, color: MUTED, marginTop: 1 }}>{a.artistName}</div>
          <div style={{ fontSize: 12, marginTop: 3 }}>{albumLine(a, metric)}</div>
        </li>
      ))}
    </ol>
  )
}

// ─── Closing sections ──────────────────────────────────────────────────────────

/** `newLabel`: what to say of artists with no earlier play here. */
export function ListeningHabits({ stats, newLabel = 'heard for the first time' }: { stats: StatsResponse; newLabel?: string }) {
  const o = stats.overview
  const hours = stats.temporal.byHour
  const peak = hours.indexOf(Math.max(...hours))
  const days = stats.temporal.byDayOfWeek
  const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const rec = stats.records

  return (
    <section style={section}>
      <h2 style={{ fontFamily: SERIF, fontSize: 30, fontWeight: 400, marginBottom: 18 }}>Listening Habits</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '28px 48px' }}>
        <figure style={{ flex: '2 1 420px', minWidth: 0 }}>
          <figcaption style={{ ...label, marginBottom: 10 }}>PLAYS BY HOUR · {timezoneName(stats.timezone).toUpperCase()}</figcaption>
          <Bars values={hours} gap={3}
            aria={`Plays by hour of day. Busiest hour: ${hourName(peak)}, ${plural(hours[peak], 'play')}.`}
            labels={<div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: MUTED, marginTop: 6 }}><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div>} />
        </figure>
        <figure style={{ flex: '1 1 240px', minWidth: 0 }}>
          <figcaption style={{ ...label, marginBottom: 10 }}>PLAYS BY WEEKDAY</figcaption>
          <Bars values={days} gap={8}
            aria={`Plays by weekday: ${days.map((v, i) => `${dayNames[i]} ${v}`).join(', ')}.`}
            labels={<div style={{ display: 'flex', gap: 8, fontSize: 11, color: MUTED, marginTop: 6 }}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} style={{ flex: 1, textAlign: 'center' }}>{d}</span>)}</div>} />
        </figure>
        <dl style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13 }}>
          {rec.mostListensInADay.listens > 0 && (
            <div><dt style={label}>BIGGEST DAY</dt><dd style={{ marginTop: 3 }}><span style={{ fontFamily: SERIF, fontSize: 22 }}>{plural(rec.mostListensInADay.listens, 'play')}</span> · {fmtDay(rec.mostListensInADay.date, { weekday: 'short', day: 'numeric', month: 'short' })}</dd></div>
          )}
          {rec.longestStreak && (
            <div><dt style={label}>LONGEST STREAK</dt><dd style={{ marginTop: 3 }}><span style={{ fontFamily: SERIF, fontSize: 22 }}>{plural(rec.longestStreak.days, 'day')}</span> · {rec.longestStreak.start === rec.longestStreak.end
              ? fmtDay(rec.longestStreak.start, { day: 'numeric', month: 'short' })
              : fmtSpan(rec.longestStreak.start, rec.longestStreak.end)}</dd></div>
          )}
          <div><dt style={label}>SPREAD</dt><dd style={{ marginTop: 3 }}>Top 10 artists account for {Math.round(stats.diversity.top10SharePercent)}% of plays; {plural(stats.discovery.newArtists, 'artist')} {stats.discovery.newArtists === 1 ? 'was' : 'were'} {newLabel}{o.collaboratorArtists > 0 ? `; ${o.collaboratorArtists} more appeared only as guests` : ''}</dd></div>
        </dl>
      </div>
    </section>
  )
}

export function Methodology({ overview }: { overview: StatsOverview }) {
  return (
    <section style={{ padding: '24px 0 26px', borderBottom: `1px solid ${INK}` }}>
      <h2 style={{ marginBottom: 12, fontSize: 11, letterSpacing: '0.14em', fontWeight: 600 }}>HOW THESE NUMBERS ARE MADE</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px 40px', fontSize: 13, lineHeight: 1.55, color: BODY }}>
        <p style={{ flex: '2 1 420px' }}>
          Minutes are <strong>estimated listening time</strong>, not measured playback: Spotify and Last.fm report each play to ListenBrainz but not how long it ran. Each play counts as its track length, cut short by the plays around it; where Spotify’s own history has been imported, its measured time is used. A play reported by both counts once. A play that ran under 30 seconds is a skip and is left out of every figure, as in Spotify Wrapped. The first play after a break of over an hour can’t be checked this way: it counts in full, so minutes could be too high by up to the uncertain amount shown. Shorter pauses aren’t detected either. Artists rank by <strong>weighted credit</strong>: on a collaboration most of the play goes to the main artists and a smaller part to featured guests, and an artist’s minutes are divided the same way. Play counts are always actual plays, so a frequent guest can rank below an artist with fewer.
        </p>
        <dl style={{ flex: '1 1 260px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 12 }}>
          {[
            ['Track lengths known', `${Math.round(overview.durationCoverage * 100)}%`],
            ['Minutes imputed', `${Math.round(overview.imputedMinutesShare * 100)}%`],
            ['Plays cut short', overview.cappedListens.toLocaleString('en-US')],
            ['Skips and doubles left out', (overview.skippedListens ?? 0).toLocaleString('en-US')],
            ['Minutes uncertain', `≤ ${(overview.uncertainMinutes ?? 0).toLocaleString('en-US')}`],
          ].map(([k, v]) => (
            <div key={k}><dt style={{ fontSize: 11, color: MUTED }}>{k}</dt><dd style={{ marginTop: 2, fontFamily: SERIF, fontSize: 22 }}>{v}</dd></div>
          ))}
        </dl>
      </div>
    </section>
  )
}
