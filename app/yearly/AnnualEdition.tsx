'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { AnnualEdition as Data, LeadDetails } from '@/analytics/site/annual/load'
import type { TopArtist } from '@/analytics/site/types'
import { Artwork } from '@/app/components/Artwork'
import {
  AlbumGrid, ArtistRows, artistFigure, artistSecond, BODY, fmt, fmtDay, leadNote, ListeningHabits, Methodology, MetricToggle, minutes, MUTED,
  num, PLACEHOLDER, plural, RULE, RunnersUp, section, SectionHead, SERIF, TrackList, label, type Metric,
} from '@/app/components/editorial'
import { AnnualMasthead } from './AnnualMasthead'
import { Moments } from './Moments'
import { RaceChart } from './RaceChart'
import { TwelveMonths } from './TwelveMonths'
import s from './yearly.module.css'

const COMPACT = { artists: 10, tracks: 6, albums: 6 }

export function AnnualEdition({ data, newest }: { data: Data; newest?: number }) {
  const { edition, stats } = data
  const complete = edition.stage === 'complete'
  // One choice for the artists and their race, so the two never disagree
  const [artistMetric, setArtistMetric] = useState<Metric>('plays')
  const [trackMetric, setTrackMetric] = useState<Metric>('plays')
  const [albumMetric, setAlbumMetric] = useState<Metric>('plays')
  const [open, setOpen] = useState({ artists: false, tracks: false, albums: false })
  const more = (k: keyof typeof open, length: number) => length > COMPACT[k] && (
    <button type="button" className={s.more} aria-expanded={open[k]} onClick={() => setOpen({ ...open, [k]: !open[k] })}>
      {open[k] ? 'Show fewer' : `Show the top ${length}`}
    </button>
  )
  const shown = (k: keyof typeof open) => (open[k] ? undefined : COMPACT[k])

  const artists = stats.rankings.artists[artistMetric]
  const lead = artists[0]
  const details = data.lead[artistMetric]
  const empty = stats.overview.totalListens === 0

  return (
    <div className="ed-wrap">
      <AnnualMasthead year={edition.year} newest={newest} />
      <main>
        <Opening data={data} />

        {empty && <p className={s.failed}>Nothing {complete ? 'was' : 'has been'} played {complete ? `in ${edition.year}` : 'this year yet'}.</p>}

        {lead && (
          <section style={section}>
            <div style={{ marginBottom: 18 }}>
              <SectionHead title="The Artists"><MetricToggle label="Rank artists by" value={artistMetric} onChange={setArtistMetric} /></SectionHead>
            </div>
            <Lead artist={lead} metric={artistMetric} details={details} note={leadNote(lead, stats)} months={data.months} complete={complete} />
            {artists.length > 1 && <div className={s.runners}><RunnersUp artists={artists.slice(1, 3)} metric={artistMetric} /></div>}
            {artists.length > 3 && <ArtistRows artists={artists.slice(3, shown('artists'))} metric={artistMetric} />}
            {more('artists', artists.length)}
          </section>
        )}

        {!empty && (
          <section style={{ ...section, display: 'flex', flexWrap: 'wrap', gap: '32px 48px' }}>
            <div style={{ flex: '1 1 440px', minWidth: 0 }}>
              <SectionHead title="On Repeat"><MetricToggle label="Rank tracks by" value={trackMetric} onChange={setTrackMetric} /></SectionHead>
              <TrackList tracks={stats.rankings.tracks[trackMetric].slice(0, shown('tracks'))} />
              {more('tracks', stats.rankings.tracks[trackMetric].length)}
            </div>
            <div style={{ flex: '1 1 440px', minWidth: 0 }}>
              <SectionHead title="The Records"><MetricToggle label="Rank albums by" value={albumMetric} onChange={setAlbumMetric} /></SectionHead>
              <AlbumGrid albums={stats.rankings.albums[albumMetric].slice(0, shown('albums'))} metric={albumMetric} />
              {more('albums', stats.rankings.albums[albumMetric].length)}
            </div>
          </section>
        )}

        <TwelveMonths months={data.months} comparison={data.comparison} />
        {data.race && <RaceChart race={data.race} year={edition.year} complete={complete} metric={artistMetric} onMetric={setArtistMetric} />}
        <Moments moments={data.milestones} />
        {!empty && <ListeningHabits stats={stats} newLabel="new to this archive" />}
        {!empty && <Methodology overview={stats.overview} />}
      </main>
      <footer className={s.foot}>
        <span>Tay Music DB · synced daily from ListenBrainz</span>
        {newest && <Link href="/yearly/preview" className={s.link} style={{ padding: 0, fontSize: 12 }}>Design preview with sample data</Link>}
        <span>Metadata: MusicBrainz · Artwork: Cover Art Archive, Deezer, iTunes</span>
      </footer>
    </div>
  )
}

function Opening({ data }: { data: Data }) {
  const { edition, stats, months } = data
  const o = stats.overview
  const complete = edition.stage === 'complete'
  const tz = stats.timezone
  const period = `1 January – ${fmtDay(data.through, { day: 'numeric', month: 'long', year: 'numeric' })}`
  return (
    <>
      <section className={s.opening}>
        <div>
          <div style={{ ...label, letterSpacing: '0.14em' }}>ANNUAL EDITION</div>
          <h1 className={s.year}>{edition.year}.</h1>
          <p className={s.subtitle}>{complete ? 'A Year in Listening' : 'A Year in Progress'}</p>
        </div>
        <div className={s.progress}>
          <div className={s.segments} role="img" aria-label={`${edition.monthsComplete} of 12 months complete`}>
            {months.map((m, i) => <span key={m.key} data-state={i < edition.monthsComplete ? 'over' : m.isCurrent ? 'now' : 'ahead'} />)}
          </div>
          <div className={s.progressText}>
            <span>{complete ? 'Twelve months, complete' : `${edition.monthsComplete} of 12 months complete`}</span>
            <span>{period}</span>
          </div>
          <div className={s.synced}>{data.lastSync ? `Last synced ${fmt(data.lastSync, tz, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'No sync recorded yet'}</div>
        </div>
      </section>
      <section style={{ display: 'flex', flexWrap: 'wrap', gap: '32px 56px', alignItems: 'flex-end', padding: '32px 0', borderBottom: `1px solid ${RULE}` }}>
        <div style={{ flex: '1 1 380px', display: 'flex', alignItems: 'baseline', gap: 16, flexWrap: 'wrap' }}>
          <div className="ed-hero" style={{ fontFamily: SERIF, fontSize: 128, lineHeight: 0.9, letterSpacing: '-0.03em' }}>{minutes(o.estimatedMinutes ?? 0)}</div>
          <div>
            <div style={{ fontFamily: SERIF, fontSize: 26, fontStyle: 'italic', lineHeight: 1.1 }}>minutes listened</div>
            <div style={{ fontSize: 13, color: MUTED, marginTop: 6 }}>
              {o.estimatedHours != null ? `≈ ${num(o.estimatedHours)} hours · ` : ''}estimated listening time
              {o.uncertainMinutes > 0 ? ` · up to ${num(o.uncertainMinutes)} min after breaks may not have played` : ''}
            </div>
          </div>
        </div>
        <dl className={`ed-stats ${s.stats}`}>
          {([
            ['PLAYS', o.totalListens], ['ARTISTS', o.uniqueArtists], ['TRACKS', o.uniqueTracks], ['ALBUMS', o.uniqueAlbums],
            ['MIN / DAY', o.avgDailyMinutes == null ? null : Math.round(o.avgDailyMinutes)], ['DAYS WITH MUSIC', data.daysWithMusic],
          ] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v == null ? '—' : num(v)}</dd></div>)}
        </dl>
      </section>
    </>
  )
}

function Lead({ artist, metric, details, note, months, complete }: {
  artist: TopArtist; metric: Metric; details: LeadDetails | null; note: string; months: Data['months']; complete: boolean
}) {
  const values = details?.byMonth[metric] ?? []
  const max = Math.max(...values.map(v => v ?? 0), 1)
  const peak = values.indexOf(Math.max(...values.map(v => v ?? 0)))
  const unit = metric === 'plays' ? 'play' : 'minute'
  const name = (i: number, month: 'short' | 'long' | 'narrow') => fmtDay(months[i].start, { month })
  return (
    <div className={s.lead}>
      <figure className={s.leadPhoto} style={{ background: PLACEHOLDER }}>
        <Artwork key={artist.name} src={artist.photoUrl} alt={artist.name} kind="artist" priority sizes="(max-width: 900px) 100vw, 640px" objectPosition="center 30%" />
      </figure>
      <div className={s.leadText}>
        <div style={{ ...label, letterSpacing: '0.14em' }}>{complete ? 'ARTIST OF THE YEAR' : 'ARTIST OF THE YEAR SO FAR'}</div>
        <div className={s.leadName}>{artist.name}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 22px', marginTop: 16, alignItems: 'baseline' }}>
          <div>
            <span style={{ fontFamily: SERIF, fontSize: 40 }}>{artistFigure(artist, metric)}</span>{' '}
            <span style={{ fontSize: 13, color: MUTED }}>{metric === 'plays' ? (artist.listens === 1 ? 'play' : 'plays') : 'minutes'}</span>
          </div>
          <div style={{ fontSize: 13, color: MUTED }}>{artistSecond(artist, metric)}</div>
        </div>
        <p style={{ marginTop: 12, fontSize: 14, lineHeight: 1.5, color: BODY }}>{note}</p>
        {details && (
          <>
            <dl className={s.leadStats}>
              <div><dt>OF LISTENING TIME</dt><dd>{artist.sharePercent}%</dd></div>
              <div><dt>DAYS HEARD</dt><dd>{num(details.days)}</dd></div>
              <div><dt>TRACKS EXPLORED</dt><dd>{num(details.tracks)}</dd></div>
            </dl>
            <figure className={s.byMonth}>
              <figcaption style={label}>{metric === 'plays' ? 'PLAYS' : 'MINUTES'} BY MONTH</figcaption>
              <ol>
                {values.map((v, i) => (
                  <li key={i} title={v == null ? undefined : `${name(i, 'long')}: ${plural(v, unit)}`}>
                    <span className={s.srOnly}>{name(i, 'long')}: {v == null ? 'no data yet' : plural(v, unit)}</span>
                    <b aria-hidden>{i === peak && v ? num(v) : ''}</b>
                    <i aria-hidden data-none={v == null || undefined} style={{ height: v == null ? 1 : Math.max(v ? 3 : 1, Math.round(v / max * 48)) }} />
                    <span aria-hidden>{name(i, 'narrow')}</span>
                  </li>
                ))}
              </ol>
            </figure>
          </>
        )}
      </div>
    </div>
  )
}
