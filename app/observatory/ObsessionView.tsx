'use client'

import { useState } from 'react'
import { Artwork } from '@/app/components/Artwork'
import type { Episode, ObsessionResult } from '@/analytics/site/observatory/schemas'
import { Choice, DataTable, day, dayIndex, Figure, INK, IVORY, MUTED, num, RULE } from './parts'
import s from './observatory.module.css'

const W = 760, H = 300, BASE = 262, TOP = 68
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
  const half = e.half_life_days ? mid(peak) + (e.half_life_days.estimate / 7) * step : null
  const moments = [{ x: mid(0), name: 'Discovery' }, { x: mid(peak), name: 'Peak' }, ...e.resurgences.map(w => ({ x: mid(at(w)), name: 'Return' }))]
    .reduce<Array<{ x: number; name: string; row: number }>>((all, m) => {
      const before = all[all.length - 1]
      return [...all, { ...m, row: before && m.x - before.x < 66 ? 1 - before.row : 0 }]
    }, [])

  const w = hover == null ? null : e.weekly[hover]
  return (
    <Figure caption="PLAYS PER WEEK" minWidth={560}
      note={w ? <>Week of {day(w.week)}: <strong>{w.plays} {w.plays === 1 ? 'play' : 'plays'}</strong></> : <><i className={s.keyBar} /> observed <i className={s.keyLine} /> fitted decline</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weekly plays of ${e.name}, from discovery on ${day(e.discovered_on)} to a peak of ${e.peak_plays} plays in the week of ${day(e.peak_week)}.`} onPointerLeave={() => setHover(null)}>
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
  const pts = e.weekly.map(w => `${x(w.week).toFixed(1)},${y(w.plays).toFixed(1)}`)
  return (
    <svg viewBox="0 0 400 32" preserveAspectRatio="none" aria-hidden>
      <line x1={0} x2={400} y1={30.5} y2={30.5} stroke={RULE} />
      <polygon points={`${x(e.weekly[0].week).toFixed(1)},30 ${pts.join(' ')} ${x(e.weekly[e.weekly.length - 1].week).toFixed(1)},30`} fill={INK} />
    </svg>
  )
}

export function ObsessionView({ result, start, end }: { result: ObsessionResult; start: string; end: string }) {
  const [kind, setKind] = useState<'all' | 'track' | 'artist'>('all')
  const [selected, setSelected] = useState(result.episodes[0]?.id)
  const e = result.episodes.find(x => x.id === selected) ?? result.episodes[0]
  if (!e) return <p className={s.empty}>No obsessions have been found.</p>
  const shown = result.episodes.filter(x => kind === 'all' || x.entity_type === kind).sort((a, b) => b.peak_week.localeCompare(a.peak_week))
  const h = e.half_life_days
  return (
    <>
      <div className={s.obsession}>
        <div>
          <div className={s.plate}><Artwork src={e.image_url} alt={e.name} kind={e.entity_type === 'artist' ? 'artist' : 'album'} sizes="320px" /></div>
          <p className={s.label} style={{ marginTop: 14 }}>{e.entity_type === 'artist' ? 'ARTIST' : 'SONG'} · {e.ended_on ? `${day(e.discovered_on, { month: 'short', year: 'numeric' })} – ${day(e.ended_on, { month: 'short', year: 'numeric' })}` : 'STILL GOING'}</p>
          <h3 className={s.featureName}>{e.name}</h3>
          {e.entity_type === 'track' && <p className={s.byline}>{e.artist_name}</p>}
        </div>
        <div style={{ minWidth: 0 }}>
          <dl className={s.figures}>
            <div><dt>Half-life</dt><dd>{h ? weeks(h.estimate) : 'Too early'}</dd><dd className={s.range}>{h ? `estimated, ${num(h.low)}–${num(h.high)} days` : 'to estimate'}</dd></div>
            <div><dt>Peak</dt><dd>{e.peak_plays} plays</dd><dd className={s.range}>week of {day(e.peak_week, { day: 'numeric', month: 'short' })}</dd></div>
            <div><dt>Lasted</dt><dd>{weeks(e.duration_days)}</dd><dd className={s.range}>{num(e.total_plays)} plays in all</dd></div>
            <div><dt>Returns</dt><dd>{e.resurgences.length || 'None'}</dd><dd className={s.range}>{e.resurgences[0] ? `first in ${day(e.resurgences[0], { month: 'short', year: 'numeric' })}` : e.ended_on ? 'has not come back' : 'not yet over'}</dd></div>
          </dl>
          <Timeline key={e.id} e={e} />
        </div>
      </div>
      <div className={s.subhead}>
        <h3>The archive of obsessions</h3>
        <Choice label="Show" value={kind} onChange={setKind} options={[['all', 'All'], ['track', 'Songs'], ['artist', 'Artists']]} />
      </div>
      <ol className={s.archive}>
        {shown.map(x => (
          <li key={x.id}>
            <button type="button" aria-pressed={x.id === e.id} onClick={() => setSelected(x.id)}>
              <span className={s.archiveName}><strong>{x.name}</strong><span>{x.entity_type === 'artist' ? 'Artist' : x.artist_name}</span></span>
              <Trace e={x} start={start} end={end} />
              <span className={s.archiveStat}>{x.half_life_days ? weeks(x.half_life_days.estimate) : '—'}<span>half-life</span></span>
              <span className={s.archiveStat}>{x.peak_plays}<span>plays at peak</span></span>
            </button>
          </li>
        ))}
      </ol>
      <p className={s.archiveAxis}><span>{day(start, { month: 'short', year: 'numeric' })}</span><span>{day(end, { month: 'short', year: 'numeric' })}</span></p>
      <DataTable title={`Weekly figures for ${e.name}`} head={['Week of', 'Plays', 'Fitted']} rows={e.weekly.map(w => [day(w.week), w.plays, w.fitted ?? '—'])} />
    </>
  )
}
