'use client'

import { useRef, useState } from 'react'
import { Picture } from '@/app/eras/Picture'
import type { Envelope, Episode, ObsessionResult } from '@/analytics/site/observatory/schemas'
import { Choice, DataTable, day, dayIndex, Figure, INK, IVORY, MUTED, num, pct, RULE } from '@/app/observatory/parts'
import s from '@/app/observatory/observatory.module.css'

const W = 760, H = 300, BASE = 262, TOP = 68
const LIST = 12
const month = (d: string) => day(d, { month: 'short', year: 'numeric' })
/** Heard for the first time in the week the obsession began, not an old favourite coming back. */
const isDiscovery = (e: Episode) => dayIndex(e.discovered_on) >= dayIndex(e.weekly[0].week)
const weeks = (days: number) => (days < 21 ? `${Math.round(days)} days` : `${Math.round(days / 7)} weeks`)

function Timeline({ e }: { e: Episode }) {
  const [hover, setHover] = useState<number | null>(null)
  const n = e.weekly.length
  const step = W / n
  const bar = Math.min(18, Math.max(2, step - 2))
  const y = (v: number) => BASE - (v / e.peak_plays) * (BASE - TOP)
  const mid = (i: number) => step * (i + 0.5)
  const at = (week: string) => e.weekly.findIndex(w => w.week === week)
  const peak = at(e.peak_week)
  const fitted = e.weekly.map((w, i) => (w.fitted == null ? null : `${mid(i).toFixed(1)},${y(Math.min(w.fitted, e.peak_plays)).toFixed(1)}`)).filter(Boolean)

  // Named moments along the top; one too close to the previous drops to a second row.
  const half = e.half_life_days ? Math.min(W - 1, mid(peak) + (e.half_life_days.estimate / 7) * step) : null
  const moments = [...(peak > 0 ? [{ x: mid(0), name: isDiscovery(e) ? 'Discovery' : 'Start' }] : []), { x: mid(peak), name: 'Peak' }, ...e.resurgences.map(w => ({ x: mid(at(w)), name: 'Return' }))]
    .reduce<Array<{ x: number; name: string; row: number }>>((all, m) => {
      const before = all[all.length - 1]
      return [...all, { ...m, row: before && m.x - before.x < 66 ? 1 - before.row : 0 }]
    }, [])

  const w = hover == null ? null : e.weekly[hover]
  return (
    <Figure caption="PLAYS PER WEEK" minWidth={560}
      note={w ? <>Week of {day(w.week)}: <strong>{w.plays} {w.plays === 1 ? 'play' : 'plays'}</strong></> : <><i className={s.keyBar} /> observed <i className={s.keyLine} /> fitted decline</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weekly plays of ${e.name}, first played on ${day(e.discovered_on)}, with a peak of ${e.peak_plays} plays in the week of ${day(e.peak_week)}.`} onPointerLeave={() => setHover(null)}>
        {[0.5, 1].map(f => <g key={f}><line x1={0} x2={W} y1={y(e.peak_plays * f)} y2={y(e.peak_plays * f)} stroke={RULE} /><text x={W} y={y(e.peak_plays * f) - 5} textAnchor="end" fontSize={11} fill={MUTED}>{f === 1 ? `${e.peak_plays} plays` : 'half'}</text></g>)}
        {moments.map(m => <g key={m.name + m.x}><line x1={m.x} x2={m.x} y1={26 + m.row * 17} y2={BASE} stroke={RULE} /><text x={Math.max(0, Math.min(m.x - 4, W - 60))} y={18 + m.row * 17} fontSize={12} fill={INK}>{m.name}</text></g>)}
        {e.weekly.map((p, i) => <rect key={p.week} x={mid(i) - bar / 2} y={y(p.plays)} width={bar} height={BASE - y(p.plays)} fill={hover == null || hover === i ? INK : '#8A8A80'} />)}
        <polyline points={fitted.join(' ')} fill="none" stroke={IVORY} strokeWidth={5} strokeLinejoin="round" />
        <polyline points={fitted.join(' ')} fill="none" stroke="#99482F" strokeWidth={2} strokeLinejoin="round" />
        <line x1={0} x2={W} y1={BASE} y2={BASE} stroke={INK} />
        {half != null && <g><path d={`M${mid(peak)} ${BASE + 8} v6 H${half} v-6`} fill="none" stroke={INK} /><text x={mid(peak)} y={BASE + 29} fontSize={12} fill={INK}>Half-life</text></g>}
        {e.weekly.map((p, i) => <rect key={p.week} x={i * step} y={0} width={step} height={H} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />)}
      </svg>
    </Figure>
  )
}

/** One obsession on the shared calendar of the archive. */
function Trace({ e, start, end }: { e: Episode; start: string; end: string }) {
  const from = dayIndex(start), span = dayIndex(end) - from + 1
  const x = (w: string) => ((dayIndex(w) + 3 - from) / span) * 400
  const y = (p: number) => 30 - (p / e.peak_plays) * 27
  const half = (3.5 / span) * 400 // each week is a step; the outline keeps a single week visible
  const pts = e.weekly.flatMap(w => [-half, half].map(d => `${(x(w.week) + d).toFixed(1)},${y(w.plays).toFixed(1)}`))
  return (
    <svg viewBox="0 0 400 32" preserveAspectRatio="none" aria-hidden>
      <line x1={0} x2={400} y1={30.5} y2={30.5} stroke={RULE} />
      <polygon points={`${(x(e.weekly[0].week) - half).toFixed(1)},30 ${pts.join(' ')} ${(x(e.weekly[e.weekly.length - 1].week) + half).toFixed(1)},30`} fill={INK} stroke={INK} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

type Checks = Envelope['validation']['checks']

/** How far to trust the fitted decline, in the model's own test figures. Nothing for the sample, which has none. */
function Trust({ checks }: { checks: Checks }) {
  const lead = (guess: string) => checks.find(c => c.name === `Error below '${guess}' guess`)?.value
  const average = lead('average'), half = lead('half of last week')
  if (average == null || half == null) return null
  return (
    <p className={s.trust}>
      How well it works: shown only the first three weeks from a peak, the model predicts the next four with {pct(average)} less error than a simple average.
      Its lead over a sharper guess, half of the last week’s plays, is small: {pct(half)}. Read half-lives as estimates.
      At most five plays of a song count per day, so a song left on overnight is not an obsession.
    </p>
  )
}

export function ObsessionView({ result, end, checks }: { result: ObsessionResult; end: string; checks: Checks }) {
  const [kind, setKind] = useState<'track' | 'artist'>(result.episodes.some(x => x.entity_type === 'track') ? 'track' : 'artist')
  const [order, setOrder] = useState<'biggest' | 'newest'>('biggest')
  const [all, setAll] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const matching = result.episodes.filter(x => x.entity_type === kind).sort((a, b) => (order === 'newest' ? b.peak_week.localeCompare(a.peak_week) : 0) || b.total_plays - a.total_plays)
  const e = matching.find(x => x.id === selected) ?? [...matching].sort((a, b) => b.total_plays - a.total_plays)[0]
  const shown = all ? matching : matching.slice(0, LIST)
  const choose = (id: string) => {
    setSelected(id)
    // The details are above the list: bring them back when they have scrolled away, under the navigation
    if (top.current && top.current.getBoundingClientRect().top < 48) top.current.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  if (!result.episodes.length) return <p className={s.empty}>No obsessions have been found.</p>
  const h = e.half_life_days
  // The calendar begins with the first obsession, not with a stray early play
  const from = result.episodes.reduce((a, x) => (x.weekly[0].week < a ? x.weekly[0].week : a), end)
  return (
    <>
      <div className={s.obsession} ref={top}>
        <div>
          <div className={s.plate}><Picture src={e.image_url} px={500} alt={e.name} kind={e.entity_type === 'artist' ? 'artist' : 'album'} sizes="320px" /></div>
          <p className={s.label} style={{ marginTop: 14 }}>{e.entity_type === 'artist' ? 'ARTIST' : 'SONG'} · {!e.ended_on ? `${month(e.weekly[0].week)} – STILL GOING` : month(e.weekly[0].week) === month(e.ended_on) ? month(e.ended_on) : `${month(e.weekly[0].week)} – ${month(e.ended_on)}`}</p>
          <h3 className={s.featureName}>{e.name}</h3>
          {e.entity_type === 'track' && <p className={s.byline}>{e.artist_name}</p>}
          {!isDiscovery(e) && <p className={s.range} style={{ marginTop: 8 }}>First played {day(e.discovered_on)}</p>}
        </div>
        <div style={{ minWidth: 0 }}>
          <dl className={s.figures}>
            <div><dt>Half-life</dt><dd>{h ? weeks(h.estimate) : e.ended_on ? 'Unclear' : 'Too early'}</dd><dd className={s.range}>{h ? `estimated, ${num(h.low)}–${num(h.high)} days` : e.ended_on ? 'no steady decline' : 'to estimate'}</dd></div>
            <div><dt>Peak</dt><dd>{e.peak_plays} plays</dd><dd className={s.range}>week of {day(e.peak_week)}</dd></div>
            <div><dt>{e.ended_on ? 'Lasted' : 'So far'}</dt><dd>{weeks(e.duration_days)}</dd><dd className={s.range}>{num(e.total_plays)} plays in all</dd></div>
            <div><dt>Returns</dt><dd>{e.resurgences.length || 'None'}</dd><dd className={s.range}>{e.resurgences[0] ? `first in ${day(e.resurgences[0], { month: 'short', year: 'numeric' })}` : 'within this obsession'}</dd></div>
          </dl>
          <Timeline key={e.id} e={e} />
        </div>
      </div>
      <div className={s.subhead}>
        <h3>The archive of obsessions</h3>
        <div className={s.choices}>
        <Choice label="Order" value={order} onChange={setOrder} options={[['biggest', 'Biggest'], ['newest', 'Newest']]} />
        <Choice label="Show" value={kind} onChange={setKind} options={([['track', 'Songs'], ['artist', 'Artists']] as const).filter(([k]) => result.episodes.some(x => x.entity_type === k))} />
        </div>
      </div>
      <ol className={s.archive}>
        {shown.map(x => (
          <li key={x.id}>
            <button type="button" aria-pressed={x.id === e.id} onClick={() => choose(x.id)}>
              <span className={s.archiveName}><strong>{x.name}</strong><span>{x.entity_type === 'artist' ? 'Artist' : x.artist_name}</span></span>
              <Trace e={x} start={from} end={end} />
              <span className={s.archiveStat}>{x.half_life_days ? weeks(x.half_life_days.estimate) : '—'}<span>half-life</span></span>
              <span className={s.archiveStat}>{x.peak_plays}<span>plays at peak</span></span>
            </button>
          </li>
        ))}
      </ol>
      <p className={s.archiveAxis}><span>{month(from)}</span><span>{month(end)}</span></p>
      {matching.length > LIST && <button type="button" className={s.more} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${matching.length}`}</button>}
      <Trust checks={checks} />
      <DataTable title={`Weekly figures for ${e.name}`} head={['Week of', 'Plays', 'Fitted']} rows={e.weekly.map(w => [day(w.week), w.plays, w.fitted ?? '—'])} />
    </>
  )
}
