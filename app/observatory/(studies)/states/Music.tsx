'use client'

import { useState } from 'react'
import { familyName, FAMILIES } from '@/analytics/site/eras/taxonomy'
import type { ArchetypesResult, AssociatedArtist, Period } from '@/analytics/site/observatory/schemas'
import { Artwork } from '@/app/components/Artwork'
import { GENRE_COLORS } from '@/app/eras/colors'
import { Choice, num, pct } from '@/app/observatory/parts'
import { colorOf } from './pieces'
import { list, nameOf, standsOut } from './words'
import s from './states.module.css'

/** Listening worth fewer full sessions than this is thin evidence for a link. */
const THIN = 60
const times = (v: number) => `${v.toFixed(1)}×`

export function Music({ result: r, period: p }: { result: ArchetypesResult; period: Period }) {
  const [id, setId] = useState<string>(r.archetypes[r.archetypes.length - 1].archetype_id)
  const j = r.archetypes.findIndex(a => a.archetype_id === id), a = r.archetypes[j], music = p.music[j], genres = r.genres.find(g => g.id === p.id)
  const worth = Math.round(p.sessions * p.shares[j].share), marks = standsOut(a.profile, 1, 4)
  const link = (x: AssociatedArtist) => <><b>{times(x.times)}</b> as much as usual<small>in {num(x.sessions)} {p.id === 'all' ? 'sessions' : `sessions of ${p.id}`}</small></>
  const families = FAMILIES.filter(f => genres && ((genres.usual[f.id] ?? 0) >= 0.01 || (genres.archetypes[j][f.id] ?? 0) >= 0.01))
    .map(f => ({ id: f.id, here: genres!.archetypes[j][f.id] ?? 0, usual: genres!.usual[f.id] ?? 0 })).sort((x, y) => y.here - x.here)
  const top = Math.max(...families.flatMap(f => [f.here, f.usual]), 0.01)
  return (
    <>
      <div className={s.fit}><Choice label="Archetype" value={id} onChange={setId} options={r.archetypes.map(x => [x.archetype_id, x.label] as const)} /></div>
      <div className={s.musicLead}>
        <div><i className={s.swatch} style={{ background: colorOf(a) }} /><h3>{a.label}, {nameOf(p)}</h3></div>
        <p>{pct(p.shares[j].share)} of the average session. Compared with other sessions: {list(marks)}.{worth < THIN && ` All its shares together are worth only about ${num(worth)} full sessions, so read these links with care.`}</p>
      </div>
      <h4 className={s.kind}>Artists</h4>
      {music.artists.length ? (
        <ul className={s.portraits}>{music.artists.map(x => <li key={x.name}><div><Artwork src={x.image_url} alt={x.name} kind="artist" sizes="(max-width: 720px) 45vw, 180px" /></div><strong>{x.name}</strong><p>{link(x)}</p></li>)}</ul>
      ) : <p className={s.quiet}>No artist stands out here.</p>}
      <h4 className={s.kind}>Albums</h4>
      {music.albums.length ? (
        <ul className={`${s.portraits} ${s.sleeves}`}>{music.albums.map(x => <li key={`${x.artist_name}|${x.name}`}><div><Artwork src={x.image_url} alt={`${x.name} by ${x.artist_name}`} kind="album" sizes="(max-width: 720px) 45vw, 180px" /></div><strong>{x.name}</strong><em>{x.artist_name}</em><p>{link(x)}</p></li>)}</ul>
      ) : <p className={s.quiet}>No album stands out here.</p>}
      <p className={s.small}>1.5× means that an artist or album takes up one and a half times as large a share of {a.label} time as of all time in the period. A session that is 60% {a.label} gives it 60% of its minutes. Two hours of average listening are mixed in before comparing, so a handful of plays cannot look like a strong link, and anything heard on fewer than three days is left out.</p>
      <h4 className={s.kind}>Genres</h4>
      {families.length ? (
        <>
          <ul className={s.genres}>
            {families.map(f => (
              <li key={f.id}>
                <span>{familyName(f.id)}</span>
                <span className={s.bar}><i style={{ width: `${f.here / top * 100}%`, background: GENRE_COLORS[f.id] }} /><u style={{ left: `${f.usual / top * 100}%` }} /></span>
                <strong>{pct(f.here)}</strong>
                <small>{f.usual >= 0.02 ? `${times(f.here / f.usual)} the usual ${pct(f.usual)}` : 'too little to compare'}</small>
              </li>
            ))}
          </ul>
          <p className={s.small}>Shares of {a.label} listening time. The upright line is the share in the period as a whole. Genres are known for {pct(genres!.classified)} of the time; the rest is left out.</p>
        </>
      ) : <p className={s.quiet}>Genres are not available for this period.</p>}
    </>
  )
}
