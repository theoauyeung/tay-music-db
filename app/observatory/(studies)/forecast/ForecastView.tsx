'use client'

import { useState, type PointerEvent } from 'react'
import { Artwork } from '@/app/components/Artwork'
import type { ForecastResult } from '@/analytics/site/observatory/schemas'
import { Choice, DataTable, day, dayIndex, Figure, INK, MUTED, num, pct, RULE } from '@/app/observatory/parts'
import s from '@/app/observatory/observatory.module.css'

const W = 1120, H = 360, BASE = 326, TOP = 24, LEFT = 48
const BAND90 = '#E3DFD4', BAND50 = '#C9C4B6'

function Trajectory({ f }: { f: ForecastResult }) {
  const [hover, setHover] = useState<number | null>(null)
  const pts = f.trajectory
  const first = dayIndex(`${f.year}-01-01`), days = dayIndex(`${f.year}-12-31`) - first
  const top = Math.max(...pts.map(p => p.projected?.high90 ?? p.observed ?? 0), 1) * 1.04
  const x = (d: string) => LEFT + ((dayIndex(d) - first) / days) * (W - LEFT)
  const y = (v: number) => BASE - (v / top) * (BASE - TOP)
  const seen = pts.filter(p => p.observed != null)
  const next = pts.filter(p => p.projected != null)
  const now = { x: x(f.as_of), y: y(f.observed_minutes) }
  const origin = `${now.x},${now.y}`
  const band = (hi: 'high50' | 'high90', lo: 'low50' | 'low90') =>
    [origin, ...next.map(p => `${x(p.date)},${y(p.projected![hi])}`), ...[...next].reverse().map(p => `${x(p.date)},${y(p.projected![lo])}`)].join(' ')
  const size = 10 ** Math.floor(Math.log10(top))
  const step = top / size > 4 ? size : size / 2
  const ticks = Array.from({ length: Math.floor(top / step) }, (_, i) => (i + 1) * step)
  const p = hover == null ? null : pts[hover]
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const at = ((e.clientX - box.left) / box.width) * W
    setHover(pts.reduce((best, q, i) => (Math.abs(x(q.date) - at) < Math.abs(x(pts[best].date) - at) ? i : best), 0))
  }
  return (
    <Figure caption={`MINUTES THROUGH ${f.year}`} minWidth={640}
      note={p ? (p.projected
        ? <>{day(p.date)}, projected: <strong>{num(p.projected.estimate)} min</strong> ({num(p.projected.low90)}–{num(p.projected.high90)})</>
        : <>{day(p.date)}, observed: <strong>{num(p.observed!)} min</strong></>)
        : <><i className={s.keyLine} style={{ background: INK }} /> observed <i className={s.keyDash} /> projected <i className={s.keyBand} style={{ background: BAND50 }} /> 50% <i className={s.keyBand} style={{ background: BAND90 }} /> 90% range</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${num(f.observed_minutes)} minutes observed by ${day(f.as_of)}; projected to reach ${num(f.projected_minutes.estimate)} by the end of the year.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        {ticks.map(t => <g key={t}><line x1={LEFT} x2={W} y1={y(t)} y2={y(t)} stroke={RULE} /><text x={0} y={y(t) + 4} fontSize={12} fill={MUTED}>{num(t)}</text></g>)}
        {Array.from({ length: 12 }, (_, m) => {
          const d = `${f.year}-${String(m + 1).padStart(2, '0')}-01`
          return <text key={m} x={x(d)} y={H - 10} fontSize={12} fill={MUTED}>{day(d, { month: 'short' })}</text>
        })}
        <polygon points={band('high90', 'low90')} fill={BAND90} />
        <polygon points={band('high50', 'low50')} fill={BAND50} />
        <polyline points={[origin, ...next.map(q => `${x(q.date)},${y(q.projected!.estimate)}`)].join(' ')} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="5 5" />
        <polyline points={seen.map(q => `${x(q.date)},${y(q.observed!)}`).join(' ')} fill="none" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
        <line x1={LEFT} x2={W} y1={BASE} y2={BASE} stroke={INK} />
        <line x1={now.x} x2={now.x} y1={TOP - 10} y2={BASE} stroke={INK} />
        <text x={now.x - 10} y={TOP} textAnchor="end" fontSize={12} fill={INK}>Observed</text>
        {W - now.x > 70 && <text x={now.x + 10} y={TOP} fontSize={12} fill={INK}>Projected</text>}
        {p && <g><line x1={x(p.date)} x2={x(p.date)} y1={TOP} y2={BASE} stroke={MUTED} /><circle cx={x(p.date)} cy={y(p.projected?.estimate ?? p.observed!)} r={4.5} fill={INK} stroke="#F7F5EF" strokeWidth={2} /></g>}
      </svg>
    </Figure>
  )
}

function Snapshots({ f }: { f: ForecastResult }) {
  const all = f.snapshots.map(q => q.projected_minutes)
  const lo = Math.min(...all.map(i => i.low)), hi = Math.max(...all.map(i => i.high))
  const at = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`
  return (
    <ol className={s.snapshots}>
      {[...f.snapshots].reverse().map(q => (
        <li key={q.as_of}>
          <span>{day(q.as_of, { day: 'numeric', month: 'short' })}</span>
          <span className={s.whisker} aria-hidden>
            <i style={{ left: at(q.projected_minutes.low), right: `calc(100% - ${at(q.projected_minutes.high)})` }} />
            <b style={{ left: at(q.projected_minutes.estimate) }} />
          </span>
          <span><strong>{num(q.projected_minutes.estimate)}</strong> <small>{num(q.projected_minutes.low)}–{num(q.projected_minutes.high)}</small></span>
          <span>{q.leader} <small>{pct(q.leader_probability)}</small></span>
        </li>
      ))}
    </ol>
  )
}

export function ForecastView({ result: f }: { result: ForecastResult }) {
  const [list, setList] = useState<'artists' | 'songs' | 'albums'>('artists')
  const t = f.projected_minutes
  const others = Math.max(0, 1 - f.number_one.reduce((sum, a) => sum + a.probability, 0))
  const unit = list === 'songs' ? 'plays' : 'minutes'
  const rows = list === 'songs' ? f.rankings.songs.map(r => ({ ...r, range: r.projected_plays })) : f.rankings[list].map(r => ({ ...r, range: r.projected_minutes }))
  const best = Math.max(...f.number_one.map(a => a.probability), 0.01)
  return (
    <>
      <div className={s.forecastLead}>
        <div>
          <p className={s.label}>PROJECTED FOR {f.year}</p>
          <p className={s.hero}>{num(t.estimate)}</p>
          <p>minutes by 31 December. {pct(t.level)} likely to fall between {num(t.low)} and {num(t.high)}.</p>
        </div>
        <div className={s.observed}>
          <p className={s.label}>OBSERVED SO FAR</p>
          <p className={s.heroSmall}>{num(f.observed_minutes)}</p>
          <p>{f.trajectory.some(p => p.observed != null) ? <>minutes by {day(f.as_of, { day: 'numeric', month: 'long' })}. Already counted, not a forecast.</> : 'minutes: the year has only just begun.'}</p>
        </div>
      </div>
      <Trajectory f={f} />
      <div className={s.forecastPair}>
        <div>
          <div className={s.subhead}><h3>Chance of finishing first</h3></div>
          <ol className={s.odds}>
            {f.number_one.map(a => (
              <li key={a.artist_id}>
                <Artwork src={a.image_url} alt={a.name} kind="artist" size={40} />
                <div><span>{a.name}</span><i style={{ width: `${(a.probability / best) * 100}%` }} /></div>
                <strong>{pct(a.probability)}</strong>
              </li>
            ))}
            {others > 0.004 && <li className={s.others}><span /><div><span>Anyone else</span></div><strong>{pct(others)}</strong></li>}
          </ol>
        </div>
        <div>
          <div className={s.subhead}>
            <h3>Projected final rankings</h3>
            <Choice label="Ranking" value={list} onChange={setList} options={[['artists', 'Artists'], ['songs', 'Songs'], ['albums', 'Albums']]} />
          </div>
          <div className={s.scroll}>
            <table className={s.rankings}>
              <thead><tr><th scope="col"><span className={s.sr}>Projected rank</span></th><th scope="col">By projected {unit}</th><th scope="col">{unit === 'plays' ? 'Plays' : 'Minutes'}, {pct(t.level)} range</th><th scope="col">Rank now</th></tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.rank}><td>{r.rank}</td><td>{r.name}{r.artist_name && <small>{r.artist_name}</small>}</td><td>{num(r.range.low)}–{num(r.range.high)}</td><td>{r.observed_rank ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className={s.subhead}><h3>How the forecast has changed</h3><p className={s.meaning}>Projected total and favourite at each date. {f.year === 2026 ? 'The months up to November were worked out afterwards, using only what was known on each date; from December on, each is kept as it was made.' : 'Never revised afterwards.'}</p></div>
      <Snapshots f={f} />
      <DataTable title="Figures behind the chart" head={['Date', 'Observed', 'Projected', '90% range']}
        rows={f.trajectory.map(p => [day(p.date), p.observed == null ? '—' : num(p.observed), p.projected ? num(p.projected.estimate) : '—', p.projected ? `${num(p.projected.low90)}–${num(p.projected.high90)}` : '—'])} />
    </>
  )
}
