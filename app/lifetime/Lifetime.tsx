'use client'

import Link from 'next/link'
import { localDate } from '@/analytics/site/calendar'
import type { LifetimeEdition } from '@/analytics/site/lifetime/types'
import { label, num, plural, SectionHead, words } from '@/app/components/editorial'
import { Masthead } from '@/app/components/Masthead'
import { Picture } from '@/app/eras/Picture'
import { Chart } from './Chart'
import type { Entry } from './entry'
import { Fingerprint } from './Fingerprint'
import { credited, longDay, percent } from './format'
import { Movement } from './Movement'
import s from './lifetime.module.css'

/** `editions`: every published one, newest first. */
export function Lifetime({ edition: e, editions }: { edition: LifetimeEdition & { hidden?: boolean }; editions: Entry[] }) {
  const newest = editions[0], published = (x: Entry | LifetimeEdition) => longDay(localDate(x.publishedAt, x.timezone))
  const unknown = e.genres.find(g => g.rank == null)
  return (
    <div className="ed-wrap">
      <Masthead current="lifetime" issue={`THE LIFETIME EDITION · ${e.year}`} />

      <header className={s.opening}>
        <div>
          <h1>Lifetime.</h1>
          <p className={s.subtitle}>The music that has stayed with me.</p>
          <dl className={s.facts}>
            <div><dt>EDITION</dt><dd>{e.year}{e.status === 'preliminary' && ', preliminary'}</dd></div>
            <div><dt>PUBLISHED</dt><dd>{published(e)}</dd></div>
            <div><dt>LISTENING COVERED</dt><dd>{longDay(e.from)} to {longDay(e.to)}</dd></div>
          </dl>
          {e.year !== newest.year && <p className={s.note}>An earlier edition, kept as it was published. <Link href="/lifetime">Read the {newest.year} edition</Link></p>}
        </div>
        <dl className={s.headline}>
          <div className={s.total}><dt>LIFETIME PLAYS</dt><dd>{num(e.plays)}</dd></div>
          <div><dt>ARTISTS</dt><dd>{num(e.artistCount)}</dd></div>
          <div><dt>SONGS</dt><dd>{num(e.songCount)}</dd></div>
          <div><dt>GENRE FAMILIES</dt><dd>{e.genreCount}</dd></div>
        </dl>
      </header>

      <section className={s.section}>
        <SectionHead title="The Defining Artists" size={36} />
        <ol className={s.defining}>
          {e.artists.slice(0, 3).map((a, i) => (
            <li key={a.key}>
              <div className={s.portrait}><Picture px={1000} src={a.image} alt={a.name} kind="artist" sizes={i ? '(max-width: 720px) 50vw, 400px' : '(max-width: 720px) 100vw, 740px'} objectPosition="center 25%" priority={i === 0} /></div>
              <p><i>{a.rank}</i><b>{a.name}</b><Movement rank={a.rank} was={a.was} /></p>
              <span>{credited(a.plays)} attributed plays · {percent(a.share)}</span>
            </li>
          ))}
        </ol>
        <Chart kind="artists" year={e.year} rows={e.artists} />
        <p className={s.note}>Attributed plays: when artists share a song, they share the play, and guests receive a small part of it. {plural(e.guests, 'artist was', 'artists were')} only ever heard as a guest; the search finds them too.{e.hidden && ' A few artists are left out of the rankings by choice; the totals and percentages still count them.'}</p>
      </section>

      <section className={s.section}>
        <SectionHead title="The Permanent Rotation" size={36} />
        <Chart kind="songs" year={e.year} rows={e.songs} />
        <p className={s.note}>Every play counts as one. Remasters and other releases of a recording are counted together; live versions and remixes are songs of their own.</p>
      </section>

      <section className={s.section}>
        <SectionHead title="A Musical Fingerprint" size={36} />
        <Fingerprint genres={e.genres} />
        <p className={s.note}>A play is divided among its artists, and each artist’s part among their genres, so nothing counts twice.{unknown && ` ${percent(unknown.share)} of plays are by artists without a known genre.`} <Link href="/methodology#data">How it works</Link></p>
      </section>

      <section className={s.section}>
        <SectionHead title="The Annual Register" size={36} />
        <ol className={s.register}>
          {editions.map(x => (
            <li key={x.year}>
              <Link href={x === newest ? '/lifetime' : `/lifetime/${x.year}`} aria-current={x.year === e.year ? 'page' : undefined}>
                <b>{x.year}</b>
                <span><small style={label}>{x.status === 'preliminary' ? 'PRELIMINARY' : 'FINAL'}{x.year === e.year ? ' · READING NOW' : ''}</small>Published {published(x)}</span>
                <span><small style={label}>NUMBER ONE ARTIST</small>{x.first}</span>
                <span><small style={label}>LIFETIME PLAYS</small>{num(x.plays)}</span>
              </Link>
            </li>
          ))}
        </ol>
        <p className={s.note}>
          {newest.status === 'preliminary'
            ? `The ${newest.year} edition will be completed once with the last plays of the year, on 1 January ${newest.year + 1}, and then never change. `
            : 'A published edition never changes. '}
          The {newest.year + 1} edition follows on 1 January {newest.year + 2}.
          {e.earlier > 0 && ` Plays include ${words(e.earlier)} from before ${longDay(e.from)}, when the continuous record begins.`}
        </p>
      </section>
    </div>
  )
}
