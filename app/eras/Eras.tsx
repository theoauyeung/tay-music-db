'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef, useState } from 'react'
import type { EraArchive } from '@/analytics/site/eras/types'
import { fmtDay, num, type Metric } from '@/app/components/editorial'
import { Masthead } from '@/app/components/Masthead'
import { ChapterView } from './ChapterView'
import { IdentityChart } from './IdentityChart'
import { Picture } from './Picture'
import { Timeline } from './Timeline'
import { montage, mins, quarterName } from './format'
import s from './eras.module.css'

export function Eras({ archive }: { archive: EraArchive }) {
  const { chapters } = archive
  const path = usePathname()
  const [metric, setMetric] = useState<Metric>('minutes')
  const detail = useRef<HTMLDivElement>(null)
  const id = path.split('/')[2]
  const chapter = chapters.find(c => c.id === id) ?? chapters.findLast(c => c.status === 'complete') ?? chapters[chapters.length - 1]

  /** The address changes without loading a page, so Back and shared links lead to the chapter. */
  const select = (to: string, scroll = false) => {
    if (to !== id) window.history.pushState(null, '', `/eras/${to}`)
    if (scroll) detail.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const from = archive.from.slice(0, 4), to = archive.to.slice(0, 4)
  const faces = montage(chapters)
  const day = (d: string) => fmtDay(d, { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className="ed-wrap">
      <Masthead current="eras" issue={`${chapters.length} CHAPTERS`} />

      <header className={s.opening}>
        <h1>Musical Eras.</h1>
        <p className={s.range} aria-label={`${from} to ${to}`}>{from}{to !== from && <><span>–</span>{to}</>}</p>
        <p className={s.subtitle}>The artists, records and sounds that defined different chapters of my life.</p>
        <ul className={s.montage}>
          {faces.map(({ chapter: c, artist }, i) => (
            <li key={artist.key}>
              <button type="button" onClick={() => select(c.id, true)} aria-label={`${artist.name}, ${quarterName(c)}: open the chapter`}>
                <span className={s.face}><Picture px={500} src={artist.photo} alt="" kind="artist" sizes="(max-width: 720px) 45vw, 300px" objectPosition="center 25%" priority={i < 3} /></span>
                <b className="clip">{artist.name}</b><small>{quarterName(c)}</small>
              </button>
            </li>
          ))}
        </ul>
        <dl className={s.summary}>
          <div><dt>YEARS TRACKED</dt><dd>{((Date.parse(archive.to) - Date.parse(archive.from)) / 86_400_000 / 365.25).toFixed(1)}</dd></div>
          <div><dt>MUSICAL CHAPTERS</dt><dd>{chapters.filter(c => c.status !== 'empty').length}</dd></div>
          <div><dt>MINUTES LISTENED</dt><dd>{num(mins(archive.ms))}</dd></div>
          <div><dt>RECORDED PLAYS</dt><dd>{num(archive.plays)}</dd></div>
        </dl>
        <p className={s.note}>{day(archive.from)} to {day(archive.to)}. A chapter is a calendar quarter. <Link href="/methodology#eras" className={s.how}>How it works</Link></p>
      </header>

      <IdentityChart archive={archive} selected={chapter.id} onSelect={q => select(q, true)} />
      <Timeline archive={archive} selected={chapter} onSelect={select} />
      <div ref={detail} className={s.detail}>
        <ChapterView key={chapter.id} archive={archive} chapter={chapter} metric={metric} onMetric={setMetric} onSelect={q => select(q, true)} />
      </div>

      <details className={s.method}>
        <summary>How these figures are made</summary>
        <p>A play counts from 30 seconds; podcasts and private sessions are left out. {Math.round(archive.measured * 1000) / 10}% of the time was measured by Spotify, the rest is estimated from when songs started and ended. Days follow Pacific time.</p>
        <p>Genres come from artists, not from single recordings: MusicBrainz tags where an artist has them, otherwise the genre of their most-played album on Deezer. An artist with several genres has their minutes divided among them by how many people chose each tag, so no minute is counted twice. {(archive.classified * 100).toFixed(1)}% of the time could be placed; the rest is shown as unclassified.</p>
        <p>The shift score is the Jensen–Shannon divergence between two quarters’ artist shares, from 0 (the same artists in the same proportions) to 100 (no artist in common).</p>
      </details>
    </div>
  )
}
