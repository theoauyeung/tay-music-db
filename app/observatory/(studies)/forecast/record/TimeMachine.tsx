'use client'

import { useState } from 'react'
import { ended, onTheWay, type Contender, type Kind, type Outcome, type PastForecast } from '@/analytics/site/observatory/forecast'
import { Choice, day, num } from '@/app/observatory/parts'
import type { Season } from '../data'
import { Face, Failed, Scrubber, Section, useYear, Who } from '../pieces'
import { heard, Trajectory } from '../Trajectory'
import { chance, dateOf, isEve, KIND_NAMES, origin, unitOf } from '../words'
import s from '../forecast.module.css'

export function TimeMachine({ opening }: { opening: Season }) {
  const file = useYear(opening.year), y = file.year, o = opening.outcome
  const [date, setDate] = useState<string | null>(null), [kind, setKind] = useState<Kind>('artists')
  // Until something is chosen: the middle of the year, where there is most to compare
  const middle = y.forecasts.findIndex(f => f.as_of >= `${y.year}-06-30`), found = date ? y.forecasts.findIndex(f => f.as_of === date) : file.complete && middle >= 0 ? middle : -1
  const at = found < 0 ? y.forecasts.length - 1 : found, f = y.forecasts[at]
  return (
    <Section id="machine" title="The Forecast Time Machine">
      {file.failed && <Failed retry={file.retry} />}
      <Scrubber year={y.year} forecasts={y.forecasts} at={at} onChange={i => setDate(y.forecasts[i].as_of)} note={<> · {origin(f)}</>} />
      {o && <Verdict f={f} o={o} />}
      <Trajectory title={`The forecast of ${isEve(f, y.year) ? `the eve of ${y.year}` : day(f.as_of, { day: 'numeric', month: 'long', year: 'numeric' })}`} year={y.year} asOf={f.as_of} observed={f.observed} seen={heard(o, f.as_of)} ahead={f.path} after={o?.running} />
      <div className={s.sectionHead} style={{ marginTop: 40 }}><h3 className={s.h3}>The ranking it projected</h3><Choice label="Ranking" value={kind} onChange={setKind} options={KIND_NAMES} /></div>
      <Compared rows={f[kind].filter(r => r.place <= 10)} kind={kind} o={o} names={y.names[kind]} />
      <p className={s.small}>Reconstructed forecasts use only plays up to their date, also for learning the settings. Two things are of today: the design of the model, and the archive itself, which was completed with Spotify’s history export in December 2026. Once stored, no forecast is changed.</p>
    </Section>
  )
}

function Verdict({ f, o }: { f: PastForecast; o: Outcome }) {
  // A year that is not over is compared on the way, never with the projection for its end
  const way = o.complete ? null : onTheWay(f, o), [said, was] = o.complete ? [f.total.estimate, o.total] : way ? [way.middle, way.heard] : [0, 0]
  const inside = way ? way.inside : o.total >= f.total.low && o.total <= f.total.high, date = (d: string) => day(d, { day: 'numeric', month: 'long' })
  return (
    <dl className={s.verdict}>
      <div><dt>It projected</dt><dd>{num(f.total.estimate)}</dd><dd>for the whole year, 80% range {num(f.total.low)} to {num(f.total.high)}</dd></div>
      <div><dt>{o.complete ? 'It became' : 'Heard so far'}</dt><dd>{num(o.total)}</dd><dd>minutes{o.complete ? '' : ` by ${date(o.until)}`}</dd></div>
      {o.complete || way
        ? <div><dt>{way ? `On ${date(way.date)}` : 'Difference'}</dt><dd>{Math.abs(Math.round((said - was) / Math.max(1, was) * 100))}%</dd><dd>{said >= was ? 'too high' : 'too low'}{way && ' for that day'}, {inside ? 'inside' : 'outside'} its {way ? 90 : 80}% range</dd></div>
        : <div><dt>Difference</dt><dd>–</dd><dd>too early to compare</dd></div>}
    </dl>
  )
}

function Compared({ rows, kind, o, names }: { rows: Contender[]; kind: Kind; o: Outcome | null; names: Season['year']['names'][Kind] }) {
  const end = (r: Contender) => o && ended(o, kind, r.id), known = rows.filter(r => end(r))
  const inside = known.filter(r => end(r)!.amount >= r.low && end(r)!.amount <= r.high).length, right = known.filter(r => (end(r)!.rank ?? 99) <= 10).length
  // Who was in the real top ten without being projected there
  const missed = o ? Object.entries(o[kind]).filter(([id, x]) => x[0] <= 10 && !rows.some(r => r.id === id)).sort((a, b) => a[1][0] - b[1][0]) : []
  return (
    <>
      <table className={s.compared}>
        <thead><tr><th scope="col">Projected</th><th scope="col"><span className={s.sr}>Name</span></th><th scope="col">Chance of top ten</th><th scope="col">Projected {unitOf(kind)}, 80%</th><th scope="col">{o?.complete ? 'Final' : 'So far'}</th><th scope="col">{o?.complete ? 'Final place' : 'Place now'}</th></tr></thead>
        <tbody>{rows.map(r => {
          const x = end(r), hit = x && x.amount >= r.low && x.amount <= r.high
          return <tr key={r.id}><td className={s.place}>{r.place}</td><th scope="row"><span className={s.name}><Face who={names[r.id]} kind={kind} size={32} /><Who who={names[r.id]} /></span></th><td>{chance(r.top10)}</td><td>{num(r.low)}–{num(r.high)}</td><td>{x ? num(x.amount) : '–'}<small>{x && (hit && o?.complete ? 'in range' : x.amount > r.high ? 'above' : o?.complete ? 'below' : '')}</small></td><td className={s.final}>{x?.rank ? `No. ${x.rank}` : '–'}</td></tr>
        })}</tbody>
      </table>
      {o && o.total > 0 && <p className={s.note}>{right} of its {rows.length === 10 ? 'ten' : rows.length} {right === 1 ? 'is' : 'are'} in the {o.complete ? 'final' : 'current'} top ten{o.complete && `, and ${inside} of ${known.length} landed inside ${known.length === 1 ? 'the' : 'their'} range`}.
        {missed.length > 0 && <> It did not project {missed.map(([id, x]) => `${o.names[kind][id]?.name ?? names[id]?.name ?? 'one more'} (No. ${x[0]})`).join(', ')}.</>}</p>}
    </>
  )
}
