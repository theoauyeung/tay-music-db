'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { ForecastResult, Interval } from '@/analytics/site/observatory/schemas'
import { Choice, DataTable, day, dayIndex, num, pct } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { MUTED, ROLE, THEME } from '@/app/research/theme'
import type { Season } from './data'
import { area, Face, line, Reader, Section, yearAxis } from './pieces'
import { aheadIn, seenIn, Trajectory } from './Trajectory'
import { chance, daysLeft, KIND_NAMES, steps, type Move } from './words'
import s from './forecast.module.css'

/** The forecast of today. `moves`: the total in every forecast of the year, when the archive has them. */
export function ForecastView({ result: f, season, moves = [] }: { result: ForecastResult; season?: Season | null; moves?: Move[] }) {
  const t = f.projected_minutes, left = daysLeft(f.as_of, f.year)
  const others = Math.max(0, 1 - f.number_one.reduce((sum, a) => sum + a.probability, 0))
  return (
    <>
      <div className={s.opening}>
        <div>
          <p className={s.label}>PROJECTED FOR {f.year}</p>
          <p className={s.hero}>{num(t.estimate)}</p>
          <p>minutes by 31 December. {pct(t.level)} of simulated years end between {num(t.low)} and {num(t.high)}.</p>
          <p className={s.small}>{f.observed_minutes > 0 ? `${num(f.observed_minutes)} of them are already heard. ${left} ${left === 1 ? 'day is' : 'days are'} left.` : 'The year has only just begun: nothing is heard yet.'}</p>
        </div>
        <div>
          <h2 className={s.h3}>Chance of finishing first</h2>
          <ol className={s.odds}>
            {f.number_one.map(a => (
              <li key={a.artist_id}><Face who={{ name: a.name, artist_name: null, image_url: a.image_url }} kind="artists" size={44} /><div><span>{a.name}</span><i style={{ width: `${a.probability * 100}%` }} /></div><strong>{chance(a.probability)}</strong></li>
            ))}
            {others > 0.004 && <li><span /><div><span className={s.small}>Anyone else</span></div><strong className={s.small}>{chance(others)}</strong></li>}
          </ol>
          {season && <p className={s.small}><Link href="/observatory/forecast/race">Follow the race through the year</Link>{season.previous && <> · <Link href={`/observatory/forecast/${season.previous}`}>How the forecast of {season.previous} went</Link></>}</p>}
        </div>
      </div>
      <Trajectory title={`Minutes through ${f.year}`} year={f.year} asOf={f.as_of} observed={f.observed_minutes} seen={seenIn(f)} ahead={aheadIn(f)} />
      <Rankings f={f} season={season} />
      {moves.length > 1 && <Moves year={f.year} moves={moves} idle={`${num(f.observed_minutes)} minutes are heard so far.`} record="/observatory/forecast/record" />}
      <DataTable title="Figures behind the charts" head={['Date', 'Heard', 'Projected', '90% range']}
        rows={f.trajectory.map(p => [day(p.date), p.observed == null ? '–' : num(p.observed), p.projected ? num(p.projected.estimate) : '–', p.projected ? `${num(p.projected.low90)}–${num(p.projected.high90)}` : '–'])} />
    </>
  )
}

function Rankings({ f, season }: { f: ForecastResult; season?: Season | null }) {
  const [list, setList] = useState<'artists' | 'songs' | 'albums'>('artists')
  const rows: Array<{ rank: number; name: string; artist_name: string | null; image_url: string | null; observed_rank: number | null; range: Interval }> =
    list === 'songs' ? f.rankings.songs.map(r => ({ ...r, range: r.projected_plays })) : f.rankings[list].map(r => ({ ...r, range: r.projected_minutes }))
  const top = Math.max(...rows.map(r => r.range.high), 1), unit = list === 'songs' ? 'plays' : 'minutes'
  const names = season ? Object.values(season.year.names[list]) : []
  return (
    <Section id="rankings" title="Projected final rankings" aside={<Choice label="Ranking" value={list} onChange={setList} options={KIND_NAMES} />}>
      <ol className={s.ranking}>
        {rows.map(r => (
          <li key={r.rank}>
            <b>{r.rank}</b>
            <Face who={{ name: r.name, artist_name: r.artist_name, image_url: r.image_url ?? names.find(n => n.name === r.name && n.artist_name === r.artist_name)?.image_url ?? null }} kind={list} />
            <span className={s.who}>{r.name}{r.artist_name && <small>{r.artist_name}</small>}</span>
            <span className={s.whisker} aria-hidden><i style={{ left: `${r.range.low / top * 100}%`, width: `${Math.max(0.6, (r.range.high - r.range.low) / top * 100)}%` }} /><u style={{ left: `${r.range.estimate / top * 100}%` }} /></span>
            <span className={s.amount}>{num(r.range.estimate)}<small>{num(r.range.low)} to {num(r.range.high)}</small></span>
            <span className={s.amount}>{r.observed_rank ? `No. ${r.observed_rank}` : '–'}<small>today</small></span>
          </li>
        ))}
      </ol>
      <p className={s.small}>In {unit}, by the middle of the simulated years. The bars hold 80% of them.</p>
    </Section>
  )
}

/** How the projected total moved, forecast after forecast. `became`: what the year ended at. */
export function Moves({ year, moves, idle, became, record }: { year: number; moves: Move[]; idle?: string; became?: number; record: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const top = Math.max(...moves.map(m => m.high), became ?? 0) * 1.02, first = moves[0], last = moves[moves.length - 1], m = hover == null ? null : moves[hover]
  const x = (d: string) => Math.max(dayIndex(`${year}-01-01`), dayIndex(d))
  return (
    <Section id="moves" title={became ? 'How the forecast moved' : 'How the forecast has moved'} lead="The projected total for the whole year, as it looked on each date. The range closes as the year fills up.">
      <Plot title="Projected total, by date of the forecast"
        summary={`From ${num(first.estimate)} (${num(first.low)} to ${num(first.high)}) at the start to ${num(last.estimate)} (${num(last.low)} to ${num(last.high)}) in the ${became ? 'last' : 'latest'} forecast.${became ? ` The year ended at ${num(became)}.` : ''}`}
        x={yearAxis(year)} y={{ domain: [0, top], ticks: steps(top), label: 'Minutes in the whole year', format: num }} height={w => (w < 600 ? 240 : 280)}
        legend={[{ name: 'Projected, median', color: ROLE.model, mark: 'dashed' }, { name: '80% range', color: ROLE.model, mark: 'band' }, ...(became ? [{ name: 'What it became', color: ROLE.observed }] : [])]}>
        {c => (
          <>
            <path d={area(moves.map(q => [c.x(x(q.as_of)), c.y(q.high)]), moves.map(q => [c.x(x(q.as_of)), c.y(q.low)]))} fill={ROLE.model} fillOpacity={THEME.bandOpacity} />
            <path d={line(moves.map(q => [c.x(x(q.as_of)), c.y(q.estimate)]))} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
            {became && <line x1={c.x(x(`${year}-01-01`))} x2={c.x(x(`${year}-12-31`))} y1={c.y(became)} y2={c.y(became)} stroke={ROLE.observed} strokeWidth={THEME.line.data} />}
            {m && <line x1={c.x(x(m.as_of))} x2={c.x(x(m.as_of))} y1={10} y2={c.y(0)} stroke={MUTED} />}
            <Reader s={c} xs={moves.map(q => x(q.as_of))} onRead={setHover} />
          </>
        )}
      </Plot>
      <p className={s.reading} aria-live="polite">{m ? <><strong>{day(m.as_of)}</strong> {num(m.estimate)}, 80% range {num(m.low)} to {num(m.high)}</> : idle ?? (became ? `The year ended at ${num(became)}.` : 'Point at the chart to read a date.')}</p>
      <p className={s.small}><Link href={record}>Open any of these forecasts in the Time Machine</Link></p>
    </Section>
  )
}
