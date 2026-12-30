'use client'

import { useMemo, useState } from 'react'
import { before, darkHorses, type Contender, type ForecastYear, type Kind, type PastForecast } from '@/analytics/site/observatory/forecast'
import { Choice, DataTable, day, dayIndex, num } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { INK, MUTED, THEME } from '@/app/research/theme'
import type { Season } from '../data'
import { apart, Dot, Face, Failed, line, Reader, Scrubber, Section, useYear, Who, yearAxis } from '../pieces'
import { chance, colorIn, dateOf, daysLeft, isEve, KIND_NAMES, leadersOf, shift, unitOf } from '../words'
import s from '../forecast.module.css'

type Goal = 'first' | 'top5' | 'top10'
const GOALS = [['first', 'First'], ['top5', 'Top five'], ['top10', 'Top ten']] as const

export function RaceView({ opening }: { opening: Season }) {
  const file = useYear(opening.year), y = file.year
  const [kind, setKind] = useState<Kind>('artists'), [goal, setGoal] = useState<Goal>('first'), [date, setDate] = useState<string | null>(null), [span, setSpan] = useState<'7' | '28'>('28')
  const leaders = useMemo(() => (file.complete ? leadersOf(y) : opening.leaders), [file.complete, y, opening.leaders])
  const found = date ? y.forecasts.findIndex(f => f.as_of === date) : -1, at = found < 0 ? y.forecasts.length - 1 : found
  const f = y.forecasts[at], then = before(y.forecasts, f, Number(span)), rows = f[kind], names = y.names[kind]
  const left = daysLeft(f.as_of, y.year)
  return (
    <>
      <div className={s.controls}>
        <Choice label="Ranking" value={kind} onChange={setKind} options={KIND_NAMES} />
      </div>
      {file.failed && <Failed retry={file.retry} />}
      <Scrubber slower={4} year={y.year} forecasts={y.forecasts} at={at} onChange={i => setDate(y.forecasts[i].as_of)} note={<> · {left} {left === 1 ? 'day' : 'days'} left · {f.how === 'published' ? 'published at the time' : 'reconstructed'}</>} />
      <Story year={y} kind={kind} at={at} />
      <Standings rows={rows} kind={kind} names={names} leaders={leaders[kind]} then={then} year={y.year} span={span} setSpan={setSpan} />
      <Section id="lines" title="How the chances moved" aside={<Choice label="Chance of finishing" value={goal} onChange={setGoal} options={GOALS} />}>
        <Chances year={y} kind={kind} goal={goal} leaders={leaders[kind]} at={at} onPick={i => setDate(y.forecasts[i].as_of)} />
      </Section>
      <Matrix rows={rows} names={names} kind={kind} />
      <Horses f={f} kind={kind} year={y} />
    </>
  )
}

/** Who was the favourite, and since when. */
function Story({ year, kind, at }: { year: ForecastYear; kind: Kind; at: number }) {
  const leads: Array<{ id: string; from: PastForecast }> = []
  for (const f of year.forecasts.slice(0, at + 1)) {
    const top = f[kind].reduce((a, b) => (b.first > a.first ? b : a), f[kind][0])
    if (top && leads[leads.length - 1]?.id !== top.id) leads.push({ id: top.id, from: f })
  }
  const now = leads[leads.length - 1], f = year.forecasts[at], p = now && f[kind].find(r => r.id === now.id)!.first
  if (!now) return null
  const name = (id: string) => year.names[kind][id]?.name ?? 'Unknown', before = [...new Set(leads.slice(0, -1).map(l => l.id))].filter(id => id !== now.id)
  return (
    <p className={s.note}><strong>{name(now.id)}</strong> {p > 0.99 ? 'has the year as good as won' : p >= 0.5 ? 'is the clear favourite' : 'leads an open race'}, with a chance of {chance(p)}{leads.length > 1 && <> and the lead since {dateOf(now.from, year.year)}</>}.
      {before.length > 0 && <> Earlier favourites: {before.slice(-4).map(name).join(', ')}.</>}</p>
  )
}

function Standings({ rows, kind, names, leaders, then, year, span, setSpan }: { rows: Contender[]; kind: Kind; names: ForecastYear['names'][Kind]; leaders: string[]; then: PastForecast | null; year: number; span: '7' | '28'; setSpan: (v: '7' | '28') => void }) {
  const shown = rows.slice(0, 10), past = (id: string) => then?.[kind].find(r => r.id === id)
  const cell = (r: Contender, goal: Goal, name: string) => {
    const d = then && shift(r[goal], past(r.id)?.[goal])
    return <td data-name={name}><span className={s.gauge} aria-hidden><i style={{ width: `${r[goal] * 100}%`, background: goal === 'first' ? colorIn(leaders, r.id) : THEME.faint }} /></span><strong>{chance(r[goal])}</strong><small>{d}</small></td>
  }
  return (
    <Section id="standings" title="The standings" aside={<Choice label="Change since" value={span} onChange={setSpan} options={[['7', 'Since last week'], ['28', 'Since last month']]} />}>
      <table className={s.standings}>
        <thead><tr><th scope="col">Projected</th><th scope="col"><span className={s.sr}>Name</span></th><th scope="col">Now</th><th scope="col">First</th><th scope="col">Top five</th><th scope="col">Top ten</th><th scope="col">{unitOf(kind) === 'plays' ? 'Plays' : 'Minutes'}, 80%</th></tr></thead>
        <tbody>{shown.map(r => (
          <tr key={r.id}>
            <td className={s.place}>{r.place}</td>
            <th scope="row"><span className={s.name}><Face who={names[r.id]} kind={kind} /><Who who={names[r.id]} /></span></th>
            <td className={s.now}>{r.now ? `No. ${r.now}` : '–'}{r.now && r.now !== r.place ? <small>{r.place < r.now ? `▲ ${r.now - r.place}` : `▼ ${r.place - r.now}`}</small> : null}</td>
            {cell(r, 'first', 'First')}{cell(r, 'top5', 'Top five')}{cell(r, 'top10', 'Top ten')}
            <td className={s.range}>{num(r.low)}–{num(r.high)}</td>
          </tr>
        ))}</tbody>
      </table>
      <p className={s.small}>{then ? `Small figures: change in points since ${dateOf(then, year)}.` : 'There is no earlier forecast to compare with.'} “Now” is the rank on the day of the forecast.</p>
    </Section>
  )
}

function Chances({ year, kind, goal, leaders, at, onPick }: { year: ForecastYear; kind: Kind; goal: Goal; leaders: string[]; at: number; onPick: (i: number) => void }) {
  const [hover, setHover] = useState<number | null>(null), all = year.forecasts
  const x = (f: PastForecast) => Math.max(dayIndex(`${year.year}-01-01`), dayIndex(f.as_of)), of = (f: PastForecast, id: string) => f[kind].find(r => r.id === id)?.[goal] ?? 0
  // The four with a colour, and everyone who was ever in reach, in grey
  const rest = useMemo(() => [...new Set(all.flatMap(f => f[kind].filter(r => r[goal] >= 0.05).map(r => r.id)))].filter(id => !leaders.includes(id)).slice(0, 14), [all, kind, goal, leaders])
  const read = all[hover ?? at], name = (id: string) => year.names[kind][id]?.name ?? 'Unknown'
  const best = [...read[kind]].sort((a, b) => b[goal] - a[goal]).slice(0, 5)
  return (
    <>
      <Plot title={`Chance of finishing ${goal === 'first' ? 'first' : goal === 'top5' ? 'in the top five' : 'in the top ten'}`}
        summary={leaders.map(id => `${name(id)}: ${chance(of(all[0], id))} at first, ${chance(of(all[all.length - 1], id))} in the last forecast`).join('. ')}
        x={yearAxis(year.year)} y={{ domain: [0, 1], ticks: [0, 0.25, 0.5, 0.75, 1], label: 'Share of simulated years', format: chance }} height={w => (w < 600 ? 280 : 360)}
        legend={[...leaders.map(id => ({ name: name(id), color: colorIn(leaders, id) })), ...(rest.length ? [{ name: 'Others in reach', color: THEME.faint }] : [])]}>
        {c => {
          const path = (id: string) => line(all.map(f => [c.x(x(f)), c.y(of(f, id))]))
          const ends = c.width > 700 ? leaders.filter(id => of(read, id) >= 0.02) : [], ys = apart(ends.map(id => c.y(of(read, id)))), px = c.x(x(read)), flip = px > c.width - 190
          return (
            <>
              {rest.map(id => <path key={id} d={path(id)} fill="none" stroke={THEME.faint} strokeWidth={1} opacity={0.6} />)}
              {[...leaders].reverse().map(id => <path key={id} d={path(id)} fill="none" stroke={colorIn(leaders, id)} strokeWidth={THEME.line.data} strokeLinejoin="round" />)}
              <line x1={px} x2={px} y1={10} y2={c.y(0)} stroke={hover == null ? INK : MUTED} />
              {leaders.map(id => <circle key={id} cx={px} cy={c.y(of(read, id))} r={THEME.marker / 2 + 0.5} fill={colorIn(leaders, id)} stroke={THEME.background} strokeWidth={1.5} />)}
              {ends.map((id, i) => <text key={id} x={px + (flip ? -10 : 10)} y={ys[i] + (of(read, id) > 0.9 ? 18 : flip ? -8 : 4)} textAnchor={flip ? 'end' : 'start'} fontSize={THEME.size.label} fill={INK} stroke={THEME.background} strokeWidth={4} paintOrder="stroke">{name(id)} {chance(of(read, id))}</text>)}
              <g onClick={() => { if (hover != null) onPick(hover) }} style={{ cursor: 'pointer' }}><Reader s={c} xs={all.map(x)} onRead={setHover} /></g>
            </>
          )
        }}
      </Plot>
      <p className={s.reading} aria-live="polite"><strong>{dateOf(read, year.year)}</strong> {best.map(r => `${name(r.id)} ${chance(r[goal])}`).join(' · ')}</p>
      <DataTable title="Figures behind the chart" head={['Forecast of', ...leaders.map(name)]} rows={all.map(f => [dateOf(f, year.year), ...leaders.map(id => chance(of(f, id)))])} />
    </>
  )
}

/** Shade of a cell: five steps, so that small chances stay visible. */
const shade = (p: number) => (p < 0.005 ? undefined : `rgba(41, 41, 35, ${(0.06 + 0.84 * Math.sqrt(p)).toFixed(2)})`)

function Matrix({ rows, names, kind }: { rows: Contender[]; names: ForecastYear['names'][Kind]; kind: Kind }) {
  const [read, setRead] = useState<{ id: string; p: number } | null>(null)
  const r = read && rows.find(x => x.id === read.id)
  return (
    <Section id="matrix" title="Every place, every chance" lead="Read a row to see where one name may finish, and a column to see who may take a place.">
      <div className={s.scroll} tabIndex={0} role="group" aria-label="Chance of each final place">
        <table className={s.matrix} onPointerLeave={() => setRead(null)}>
          <thead><tr><th scope="col"><span className={s.sr}>Name</span></th>{Array.from({ length: 10 }, (_, p) => <th key={p} scope="col">{p + 1}</th>)}<th scope="col">11+</th></tr></thead>
          <tbody>{rows.slice(0, 12).map(x => (
            <tr key={x.id}>
              <th scope="row"><Who who={names[x.id]} /></th>
              {[...x.places, Math.max(0, 1 - x.top10)].map((p, i) => <td key={i} style={{ background: shade(p), color: p > 0.3 ? THEME.background : INK }} onPointerEnter={() => setRead({ id: x.id, p: i })}>{p >= 0.005 ? Math.round(p * 100) : ''}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className={s.reading} aria-live="polite">{r && read ? <><strong>{names[r.id]?.name}</strong> finishes {read.p < 10 ? `number ${read.p + 1}` : 'outside the top ten'} in {num((read.p < 10 ? r.places[read.p] : 1 - r.top10) * 2000)} of 2,000 simulated years</> : `Chances in percent, ${KIND_NAMES.find(k => k[0] === kind)![1].toLowerCase()}. Empty: under half a percent.`}</p>
    </Section>
  )
}

function Horses({ f, kind, year }: { f: PastForecast; kind: Kind; year: ForecastYear }) {
  const found = darkHorses(f[kind]).slice(0, 6), left = daysLeft(f.as_of, year.year), names = year.names[kind], what = kind.slice(0, -1)
  return (
    <Section id="horses" title="The dark horses" lead="Projected to finish higher than they stand today, with a real chance of the top five or the top ten.">
      {isEve(f, year.year) ? <p className={s.quiet}>Nothing has been heard yet, so nobody is ahead or behind.</p>
        : !found.length ? <p className={s.quiet}>Nobody on {day(f.as_of, { day: 'numeric', month: 'long' })}. {left < 45 ? 'With so little of the year left, the order hardly changes any more.' : 'The front runners are also those who are played most now.'}</p> : (
          <ul className={s.horses}>{found.map(r => {
            const pace = r.share > 0 ? r.lately / r.share : null
            return (
              <li key={r.id}>
                <Face who={names[r.id]} kind={kind} size={72} />
                <div>
                  <h3><Who who={names[r.id]} /></h3>
                  <p className={s.climb}><span>{r.now ? `No. ${r.now} now` : 'Not heard yet this year'}</span> → <strong>No. {r.place} projected</strong></p>
                  <p>{chance(r.top5)} top five · {chance(r.top10)} top ten</p>
                  <p className={s.small}>{pace == null ? 'Known from earlier years.' : pace >= 1.15 ? `Played ${pace.toFixed(1)}× as much in the last four weeks as in the year so far.` : pace <= 0.85 ? 'Quieter lately. The model expects a return towards their usual share.' : 'Played about as much lately as in the year so far.'}</p>
                </div>
              </li>
            )
          })}</ul>
        )}
      <details className={s.more}><summary>What about {kind === 'artists' ? 'an artist' : `${what === 'album' ? 'an' : 'a'} ${what}`} I have not discovered yet?</summary>
        <p>The model keeps room for music it has never heard, so that known names do not get all the listening. How much newcomers take together is tested. How far a single one gets is not reliable: over 13-week stretches the model gave a new artist a 10% chance of reaching the top ten, and it happened in 40% of them. So no such chance is shown here.</p></details>
    </Section>
  )
}
