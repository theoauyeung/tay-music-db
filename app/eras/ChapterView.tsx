'use client'

import { useState } from 'react'
import Link from 'next/link'
import { familyName, UNCLASSIFIED } from '@/analytics/site/eras/taxonomy'
import type { Chapter, EraAlbum, EraArchive, Mover, Newcomer } from '@/analytics/site/eras/types'
import { fmtDay, label, MetricToggle, num, plural, SectionHead, TrackList, type Metric } from '@/app/components/editorial'
import { GENRE_COLORS } from './colors'
import { leader, mins, ordered, pct, points, quarterName } from './format'
import { Picture, sized } from './Picture'
import s from './eras.module.css'

interface Props { archive: EraArchive; chapter: Chapter; metric: Metric; onMetric: (m: Metric) => void; onSelect: (id: string) => void }

const both = (x: { ms: number; plays: number }, metric: Metric) => {
  const [m, p] = [`${num(mins(x.ms))} min`, plural(x.plays, 'play')]
  return metric === 'minutes' ? `${m} · ${p}` : `${p} · ${m}`
}

export function ChapterView({ archive, chapter: c, metric, onMetric, onSelect }: Props) {
  const [allArtists, setAllArtists] = useState(false)
  const [allSongs, setAllSongs] = useState(false)
  const [allAlbums, setAllAlbums] = useState(false)
  const { chapters } = archive
  const i = chapters.indexOf(c), prev = chapters[i - 1], next = chapters[i + 1]
  const lead = leader(c)
  const day = (d: string) => fmtDay(d, { day: 'numeric', month: 'long', year: 'numeric' })
  const artists = ordered(c.artists, metric).slice(0, 25), songs = ordered(c.songs, metric).slice(0, 25), albums = ordered(c.albums, metric).slice(0, 25)
  const toggle = <MetricToggle label="Rank by" value={metric} onChange={onMetric} />
  const more = (open: boolean, set: (b: boolean) => void, n: number, what: string) => n > 5 && (
    <button type="button" className={s.more} aria-expanded={open} onClick={() => set(!open)}>{open ? 'Show the top five' : `Show the top ${n} ${what}`}</button>
  )

  return (
    <article aria-label={`Chapter ${c.number}: ${c.title}`}>
      <header className={s.chapter}>
        <div className={s.chapterText}>
          <p style={label}>CHAPTER {c.number} · {quarterName(c).toUpperCase()}</p>
          <h2>{c.title}</h2>
          {c.status === 'partial' && <p className={s.partial}>A short chapter: the archive begins on {day(c.from)}.</p>}
          {c.status === 'current' && <p className={s.partial}>Still being written: figures through {day(c.to)}.</p>}
          <p className={s.description}>{c.description}</p>
          {c.titleBasis && <p className={s.note}>Why this title: {c.titleBasis}.</p>}
          {c.definingAlbum && (
            <div className={s.defining}>
              <div><Picture px={500} src={c.definingAlbum.cover} alt={`${c.definingAlbum.title} cover`} kind="album" sizes="150px" /></div>
              <p><span style={label}>THE DEFINING RECORD</span><b>{c.definingAlbum.title}</b>{c.definingAlbum.artist}<small>{both(c.definingAlbum, 'minutes')}</small></p>
            </div>
          )}
        </div>
        {lead && (
          <figure className={s.portrait}>
            <div><Picture px={1000} src={lead.photo} alt={lead.name} kind="artist" sizes="(max-width: 900px) 100vw, 620px" objectPosition="center 25%" /></div>
            <figcaption>{lead.name}, the most-played artist of the chapter</figcaption>
          </figure>
        )}
        {c.status !== 'empty' && (
          <dl className={s.figures}>
            {([['MINUTES', mins(c.ms)], ['PLAYS', c.plays], ['ARTISTS', c.artistCount], ['SONGS', c.songCount], ['ALBUMS', c.albumCount]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{num(v)}</dd></div>)}
          </dl>
        )}
      </header>

      {c.status !== 'empty' && <>
        <section className={s.section}>
          <SectionHead title="The Defining Artists" size={36}>{toggle}</SectionHead>
          <ol className={s.artists}>
            {artists.slice(0, 3).map((a, k) => (
              <li key={a.key}>
                <div className={s.artistPhoto}><Picture px={1000} src={a.photo} alt={a.name} kind="artist" sizes="(max-width: 720px) 100vw, 520px" objectPosition="center 25%" /></div>
                <p><i>{k + 1}</i><b>{a.name}</b></p>
                <span>{both(a, metric)} · {pct(a.share)} of the time</span>
              </li>
            ))}
          </ol>
          <ol className={s.rows} start={4}>
            {artists.slice(3, allArtists ? 25 : 5).map((a, k) => (
              <li key={a.key}><i>{k + 4}</i><Picture px={250} src={a.photo} alt="" kind="artist" size={44} objectPosition="center 25%" /><b className="clip">{a.name}</b><span>{both(a, metric)}</span><em>{pct(a.share)}</em></li>
            ))}
          </ol>
          {more(allArtists, setAllArtists, artists.length, 'artists')}
        </section>

        <section className={s.section}>
          <SectionHead title="The Soundtrack" size={36}>{toggle}</SectionHead>
          <div className={allSongs ? s.songsWide : s.songs}>
            <TrackList direct tracks={songs.slice(0, allSongs ? 25 : 5).map((t, k) => ({ recordingMbid: null, trackName: t.title, artistName: t.artist, artworkUrl: sized(t.cover, 250) ?? t.cover, listens: t.plays, estimatedMinutes: mins(t.ms), rank: k + 1, rankChange: null }))} />
          </div>
          {more(allSongs, setAllSongs, songs.length, 'songs')}
        </section>

        <section className={s.section}>
          <SectionHead title="The Records" size={36}>{toggle}</SectionHead>
          <ol className={s.records}>{albums.slice(0, 5).map((a, k) => <Sleeve key={a.key} album={a} rank={k + 1} metric={metric} large={k === 0} />)}</ol>
          {allAlbums && <ol className={s.moreRecords}>{albums.slice(5).map((a, k) => <Sleeve key={a.key} album={a} rank={k + 6} metric={metric} />)}</ol>}
          {more(allAlbums, setAllAlbums, albums.length, 'records')}
        </section>

        <Fingerprint chapter={c} previous={prev} />
        <Direction chapter={c} previous={prev} />
      </>}

      <nav className={s.turn} aria-label="Chapters">
        {prev ? <button type="button" onClick={() => onSelect(prev.id)}><small>← CHAPTER {prev.number}</small>{prev.title}</button> : <span />}
        {next ? <button type="button" onClick={() => onSelect(next.id)}><small>CHAPTER {next.number} →</small>{next.title}</button> : <span />}
      </nav>
    </article>
  )
}

function Sleeve({ album: a, rank, metric, large }: { album: EraAlbum; rank: number; metric: Metric; large?: boolean }) {
  return (
    <li>
      <div className={s.sleeve}><Picture px={large ? 1000 : 500} src={a.cover} alt={`${a.title} cover`} kind="album" sizes={large ? '(max-width: 720px) 100vw, 560px' : '(max-width: 720px) 45vw, 270px'} /></div>
      <p><i>{rank}</i><b className="clip" title={a.title}>{a.title}</b></p>
      <span className="clip">{a.artist}</span><span>{both(a, metric)}</span>
    </li>
  )
}

function Fingerprint({ chapter: c, previous }: { chapter: Chapter; previous?: Chapter }) {
  const known = c.genres.filter(g => g.share > 0)
  const unknown = known.find(g => g.id === UNCLASSIFIED)
  const change = new Map(c.change?.genreShift != null ? c.change.genres.map(g => [g.id, g.points]) : [])
  const total = 1 - (unknown?.share ?? 0)
  return (
    <section className={s.section}>
      <SectionHead title="What This Era Sounded Like" size={36} />
      {c.genreNote && <p className={s.lede}>{c.genreNote}</p>}
      <div className={s.bar} role="img" aria-label={known.map(g => `${familyName(g.id)} ${pct(g.share)}`).join(', ')}>
        {known.map(g => <i key={g.id} title={`${familyName(g.id)}: ${(g.share * 100).toFixed(1)}%`} style={{ flexGrow: g.share, background: GENRE_COLORS[g.id] }} />)}
      </div>
      <ol className={s.genres}>
        {known.filter(g => g.id !== UNCLASSIFIED).map(g => (
          <li key={g.id}>
            <i style={{ background: GENRE_COLORS[g.id] }} />
            <div><b>{familyName(g.id)}</b><span>{g.subs.filter(x => x.share >= 0.005).slice(0, 4).map(x => x.name).join(', ')}</span></div>
            <strong>{pct(total ? g.share / total : 0)}</strong>
            <em>{change.has(g.id) ? `${points(change.get(g.id)!)} pts` : ''}</em>
          </li>
        ))}
      </ol>
      <p className={s.note}>
        Percentages are of the {pct(total)} of listening time with a known genre{unknown ? `; the other ${pct(unknown.share)} is the grey part of the bar` : ''}.
        {previous && change.size > 0 ? ` Points compare with ${quarterName(previous)}.` : ''}
      </p>
    </section>
  )
}

function Direction({ chapter: c, previous }: { chapter: Chapter; previous?: Chapter }) {
  const d = c.change
  if (!d || !previous) {
    return (
      <section className={s.section}>
        <SectionHead title="A Change in Direction" size={36} />
        <p className={s.lede}>{previous ? 'The quarter before this one was silent, so there is nothing to compare with.' : 'The archive starts here, so there is no earlier chapter to compare with.'}</p>
      </section>
    )
  }
  const change = (m: Mover) => `${pct(m.before)} → ${pct(m.after)}`
  const heard = (n: Newcomer) => plural(n.plays, 'play')
  const wider = d.variety.after / d.variety.before
  const uneven = previous.status === 'partial' || c.status === 'current'
  return (
    <section className={s.section}>
      <SectionHead title="A Change in Direction" size={36} />
      <div className={s.direction}>
        <div className={s.score}>
          <p style={label}>MUSICAL SHIFT SCORE</p>
          {d.artistShift == null ? <p className={s.lede}>Too little listening to compare.</p> : <>
            <strong>{d.artistShift}</strong><span>out of 100</span>
            <div className={s.scale} aria-hidden><i style={{ left: `${d.artistShift}%` }} /></div>
            <p>{d.ranked > 2 && (d.rank === 1 ? `The largest change of artists between any two chapters. ` : d.rank === d.ranked ? 'The smallest change of artists between any two chapters. ' : `Number ${d.rank} of ${d.ranked} changes, largest first. `)}0 is the same artists in the same proportions, 100 is no artist in common.</p>
            {d.genreShift != null && <p>By genre the score is {d.genreShift.toFixed(1)}. With only eight families it runs far lower than the score for artists.</p>}
            <p><Link href="/methodology#eras" className={s.how} aria-label="How the shift score works">How it works</Link></p>
          </>}
        </div>
        <div className={s.shifts}>
          <List title="Rising" empty="No artist gained half a point." rows={d.rising.map(m => [m.name, change(m)])} />
          <List title="Fading" empty="No leading artist fell away." rows={d.falling.map(m => [m.name, change(m)])} />
          <List title="New to the archive" empty="No new artists." rows={d.firstTime.map(n => [n.name, heard(n)])} />
          <List title="Returning after 90 days or more" empty="No one came back." rows={d.returning.map(n => [n.name, `${heard(n)}, ${n.away} days away`])} />
        </div>
      </div>
      <p className={s.lede}>
        {plural(d.newArtists, 'artist')} appeared for the first time, with {pct(d.newShare)} of the listening.{' '}
        {wider > 1.1 ? 'Listening spread out' : wider < 0.9 ? 'Listening narrowed' : 'Listening was about as varied as before'}: the ten most-played artists took {pct(d.topTen.after)} of the time, against {pct(d.topTen.before)} in the chapter before.
      </p>
      <p className={s.note}>Compared with {quarterName(previous)}{uneven ? '. One of the two is incomplete, so treat the differences with care' : ''}.{previous.number === 1 ? ' With so little archive before it, “new” here means only not heard since the archive began.' : ''}</p>
    </section>
  )
}

function List({ title, rows, empty }: { title: string; rows: Array<[string, string]>; empty: string }) {
  return (
    <div>
      <h3>{title}</h3>
      {rows.length ? <ul>{rows.map(([a, b]) => <li key={a}><span className="clip">{a}</span><small>{b}</small></li>)}</ul> : <p className={s.note}>{empty}</p>}
    </div>
  )
}
