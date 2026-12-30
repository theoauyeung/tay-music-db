'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionDetail, SessionRow, SessionYear } from '@/analytics/site/observatory/behaviour'
import type { Archetype } from '@/analytics/site/observatory/schemas'
import { Artwork } from '@/app/components/Artwork'
import { day, num, pct } from '@/app/observatory/parts'
import { colorOf, Legend, Stack } from './pieces'
import { list, monthName, span, standsOut } from './words'
import o from '@/app/observatory/observatory.module.css'
import s from './states.module.css'

type Row = Omit<SessionRow, 'artists'> & { artists: string[] }
type Sort = 'recent' | 'mixed' | 'album' | number   // a number: the most of that archetype

const LENGTHS = { any: ['Any length', 0, Infinity], short: ['Under 30 min', 0, 30], medium: ['30 to 60 min', 30, 60], long: ['1 to 2 hours', 60, 120], longest: ['Over 2 hours', 120, Infinity] } as const
const NOTHING = { month: '', archetype: '', least: '0.5', length: 'any' as keyof typeof LENGTHS, artist: '', mixed: false }
const PAGE = 8
const least = (x: Row) => Math.max(...x.shares)
const when = (x: SessionDetail) => `${day(x.id.slice(0, 10), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${x.part}`
/** An ID is the day and the number of the session on that day. */
const newest = (a: Row, b: Row) => b.id.slice(0, 10).localeCompare(a.id.slice(0, 10)) || Number(b.id.slice(11)) - Number(a.id.slice(11))

async function get<T>(query: string): Promise<T> {
  const res = await fetch(`/api/observatory/sessions?${query}`)
  if (!res.ok) throw new Error(String(res.status))
  return res.json() as Promise<T>
}

/** Every eligible session of the chosen years. They are fetched only when this part of the page comes near. */
export function SessionExplorer({ archetypes, features, years }: { archetypes: Archetype[]; features: string[]; years: string[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<Row[] | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0)
  const [filter, setFilter] = useState(NOTHING), [sort, setSort] = useState<Sort>('recent')
  const [shown, setShown] = useState(PAGE), [chosen, setChosen] = useState<string | null>(null)
  const wanted = years.join()

  useEffect(() => {
    let gone = false
    const load = () => Promise.all(wanted.split(',').map(y => get<SessionYear>(`year=${y}`)))
      .then(all => { if (!gone) setRows(all.flatMap(y => y.sessions.map(x => ({ ...x, artists: x.artists.map(i => y.artists[i]) })))) })
      .catch(() => { if (!gone) setFailed(true) })
    const seen = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { seen.disconnect(); load() } }, { rootMargin: '800px' })
    seen.observe(box.current!)
    return () => { gone = true; seen.disconnect() }
  }, [wanted, tries])

  const months = useMemo(() => [...new Set((rows ?? []).map(x => x.id.slice(0, 7)))].sort(), [rows])
  const artists = useMemo(() => {
    const n = new Map<string, number>()
    for (const x of rows ?? []) for (const a of x.artists) n.set(a, (n.get(a) ?? 0) + 1)
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 300).map(x => x[0])
  }, [rows])
  const found = useMemo(() => {
    const [, from, to] = LENGTHS[filter.length], q = filter.artist.trim().toLowerCase()
    const kept = (rows ?? []).filter(x => (!filter.month || x.id.startsWith(filter.month)) && x.span >= from && x.span < to
      && (!filter.mixed || least(x) <= 0.5) && (!filter.archetype || x.shares[Number(filter.archetype)] >= Number(filter.least))
      && (!q || x.artists.some(a => a.toLowerCase().includes(q))) && (sort !== 'album' || x.album >= 0.5))
    const recent = newest
    const by = sort === 'recent' ? recent : sort === 'mixed' ? (a: Row, b: Row) => least(a) - least(b) || recent(a, b)
      : sort === 'album' ? (a: Row, b: Row) => b.span - a.span || recent(a, b) : (a: Row, b: Row) => b.shares[sort] - a.shares[sort] || b.plays - a.plays || recent(a, b)
    return kept.sort(by)
  }, [rows, filter, sort])

  const change = (x: Partial<typeof NOTHING>) => { setFilter({ ...filter, ...x }); setShown(PAGE); setChosen(null) }
  const find = (x: Sort) => { setSort(x); setFilter(NOTHING); setShown(PAGE); setChosen(null) }
  const open = chosen ?? found[0]?.id ?? null
  const quick: Array<[Sort, string]> = [['recent', 'Most recent'], ...archetypes.map((a, j): [Sort, string] => [j, `Most ${a.label}`]), ['mixed', 'Most mixed'], ['album', 'Long album sessions']]

  return (
    <div ref={box} className={s.explorer}>
      <div className={s.quick} role="group" aria-label="Find sessions">
        {quick.map(([k, name]) => <button key={name} type="button" aria-pressed={sort === k} onClick={() => find(k)}>{name}</button>)}
      </div>
      <div className={s.filters}>
        <label>Month<select value={filter.month} onChange={e => change({ month: e.target.value })}><option value="">All months</option>{months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select></label>
        <label>Weight<span>
          <select aria-label="Archetype" value={filter.archetype} onChange={e => change({ archetype: e.target.value })}><option value="">Any archetype</option>{archetypes.map((a, j) => <option key={a.archetype_id} value={j}>{a.label}</option>)}</select>
          <select aria-label="Least weight" disabled={!filter.archetype} value={filter.least} onChange={e => change({ least: e.target.value })}>{[0.25, 0.5, 0.75].map(v => <option key={v} value={v}>{pct(v)} or more</option>)}</select>
        </span></label>
        <label>Length<select value={filter.length} onChange={e => change({ length: e.target.value as keyof typeof LENGTHS })}>{Object.entries(LENGTHS).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select></label>
        <label>Artist<input type="search" list="session-artists" placeholder="Any artist" value={filter.artist} onChange={e => change({ artist: e.target.value })} /><datalist id="session-artists">{artists.map(a => <option key={a} value={a} />)}</datalist></label>
        <label className={s.tick}><input type="checkbox" checked={filter.mixed} onChange={e => change({ mixed: e.target.checked })} />Without a majority</label>
      </div>
      {failed ? <p className={s.quiet}>The sessions could not be loaded just now. <button type="button" className={o.more} onClick={() => { setFailed(false); setTries(tries + 1) }}>Try again</button></p>
        : !rows ? <p className={s.quiet} role="status">Loading the sessions…</p>
          : (
            <>
              <div className={s.found}><p role="status">{num(found.length)} {found.length === 1 ? 'session' : 'sessions'}</p><Legend archetypes={archetypes} /></div>
              {!found.length ? <p className={s.quiet}>No session fits all of these. <button type="button" className={o.more} onClick={() => find('recent')}>Show all sessions</button></p> : (
                <div className={s.browse}>
                  <div>
                    <ul className={s.sessions}>
                      {found.slice(0, shown).map(x => (
                        <li key={x.id}>
                          <button type="button" aria-pressed={x.id === open} onClick={() => { setChosen(x.id); if (window.innerWidth <= 900) document.getElementById('session')?.scrollIntoView({ block: 'start' }) }}>
                            <strong>{day(x.id.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</strong>
                            <span>{x.part[0].toUpperCase() + x.part.slice(1)} · {span(x.span)} · {x.plays} tracks</span>
                            <Stack archetypes={archetypes} shares={x.shares} height={8} />
                          </button>
                        </li>
                      ))}
                    </ul>
                    {found.length > shown && <button type="button" className={o.more} onClick={() => setShown(shown + 2 * PAGE)}>Show more</button>}
                  </div>
                  <div id="session" className={s.session}>{open && <Session key={open} id={open} archetypes={archetypes} features={features} />}</div>
                </div>
              )}
            </>
          )}
    </div>
  )
}

const TRACKS = 12

function Session({ id, archetypes, features }: { id: string; archetypes: Archetype[]; features: string[] }) {
  const [x, setX] = useState<SessionDetail | 'failed' | null>(null), [all, setAll] = useState(false)
  useEffect(() => {
    let gone = false
    get<SessionDetail>(`id=${id}`).then(v => { if (!gone) setX(v) }).catch(() => { if (!gone) setX('failed') })
    return () => { gone = true }
  }, [id])
  if (!x) return <p className={s.quiet} role="status">Opening the session…</p>
  if (x === 'failed') return <p className={s.quiet}>The details of this session are not available just now.</p>

  const profile = features.map((feature, i) => ({ feature, z: x.z[i] })), marks = standsOut(profile)
  const order = archetypes.map((a, j) => ({ a, v: x.shares[j] })).sort((a, b) => b.v - a.v)
  const played = Math.round(x.tracks.reduce((t, y) => t + y.minutes, 0))
  return (
    <article aria-live="polite">
      <h3>{when(x)}</h3>
      <dl className={s.facts}>
        <div><dt>Length</dt><dd>{span(x.span)}</dd></div>
        <div><dt>Tracks</dt><dd>{x.tracks.length}</dd></div>
        <div><dt>Artists</dt><dd>{x.artists}</dd></div>
        <div><dt>Album in order</dt><dd>{pct(x.album)}</dd></div>
      </dl>
      <h4>Behavioral composition</h4>
      <Stack archetypes={archetypes} shares={x.shares} height={22} />
      <p className={s.composition}>{order.map(({ a, v }) => <span key={a.archetype_id}><i style={{ background: colorOf(a) }} />{a.label} <b>{pct(v)}</b></span>)}</p>
      <h4>Why these weights</h4>
      <p>{marks.length ? `What sets it apart from an average session: ${list(marks)}.` : 'On every measurement it lies close to an average session.'}{!x.fits && ' It is an unusual session: even the nearest mixture of archetypes describes it only loosely.'}</p>
      <p className={s.small}><Link href="/observatory/states/method" className={o.link}>How the weights are worked out</Link></p>
      <h4>Track by track</h4>
      <ol className={s.tracks}>
        {x.tracks.slice(0, all ? undefined : TRACKS).map((t, i) => (
          <li key={i}>
            <span aria-hidden>{i + 1}</span>
            <Artwork src={t.image_url} alt={t.album ?? t.title} kind="album" size={40} />
            <span><strong>{t.title}</strong><small>{t.artist}{t.album && ` · ${t.album}`}</small></span>
          </li>
        ))}
      </ol>
      {x.tracks.length > TRACKS && <button type="button" className={o.more} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${x.tracks.length} tracks`}</button>}
      <p className={s.small}>{span(played)} of music. {x.measured ? 'Lengths were recorded by Spotify.' : 'Lengths are partly estimated: this session was recorded live, without the exact length of each play.'}</p>
    </article>
  )
}
