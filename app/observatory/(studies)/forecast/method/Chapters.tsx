'use client'

import { useMemo, useState, type ReactNode } from 'react'
import type { Evaluations } from '@/analytics/site/observatory/evaluations'
import type { PastForecast } from '@/analytics/site/observatory/forecast'
import { Choice, day, num, pct } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { CONTENDERS, INK, MUTED, ROLE, THEME } from '@/app/research/theme'
import { line } from '../pieces'
import s from '../forecast.module.css'

interface Week { date: string; minutes: number }

/** Six chapters: one idea and one drawing each. They describe analytics/models/observatory/forecast/wrapped_forecast.py as it is. */
export function Chapters({ weeks, settings, tested, held }: { weeks: Week[]; settings: PastForecast['settings'] | null; tested: Evaluations['forecast'] | null; held: string | null }) {
  const level = settings?.level, shares = settings?.shares, few = (v: [number, number], show: (n: number) => string = String) => (v[0] === v[1] ? show(v[0]) : `${show(v[0])} to ${show(v[1])}`)
  return (
    <div className={s.chapters}>
      <Chapter n={1} title="Learning from the past" drawing={<Memory />}
        more={<><p>A week that is <i>a</i> weeks old gets the weight 0.5<sup>a / half-life</sup>.</p>{level && shares && <p>Half-lives in use now: {few(level.memory)} weeks for how much is played, {few(shares.memory)} for who is played.</p>}</>}>
        <p>Last week says more about next week than a week last spring. So every past week has a weight, and the weight halves with age.</p>
        <p>With a half-life of four weeks, a week from a month ago counts half as much as the latest one. Move the slider to see what a longer or shorter memory does.</p>
      </Chapter>
      <Chapter n={2} title="How much music will I listen to?" drawing={<Bootstrap weeks={weeks} memory={4} drift={0.08} />}
        more={<><p>In statistics: a recency-weighted bootstrap, multiplied by the exponential of a random walk. Each change stays for all later weeks, which is why the range widens with time.</p>{level && <p>Typical weekly change in use now: {few(level.drift, v => pct(v))}.</p>}</>}>
        <p>To build a future week, the model copies a real one, more often a recent one. Then it makes it a little bigger or smaller, because habits change.</p>
        <p>One step after the other, until New Year. A quiet week can follow a busy one, just as it does in life.</p>
      </Chapter>
      <Chapter n={3} title="What music will I listen to?" drawing={<Preference pull={shares?.pull ?? null} />}
        more={<><p>The distance is measured as a logarithm and follows an AR(1) process: part of it is left each week, and a random surprise is added. The surprise stands for what nobody can foresee, such as a new album.</p>{shares && <p>In use now: {few(shares.pull!, v => pct(v))} of the distance is left after a week.</p>}</>}>
        <p>Every artist has a usual share of my listening, and a share right now. In an obsession the two are far apart.</p>
        <p>The model lets the share return towards usual, a part of the way each week. How slowly is learned from the past: obsessions may last, but they are not expected to last forever.</p>
      </Chapter>
      <Chapter n={4} title="Combining the two" drawing={<Equation />}
        more={<p>All shares of a week add up to 100%, including a part for music not heard yet and for everyone too small to follow one by one. Songs have simulated weeks of their own, because they are ranked by plays.</p>}>
        <p>Multiply how much by who, and a simulated week is divided among artists. Add up the weeks, start from what is already heard, and there is a year-end ranking.</p>
        <p>Albums work the same way, in minutes. Songs do too, in plays.</p>
      </Chapter>
      <Chapter n={5} title="Turning simulations into probabilities" drawing={<Counting />}
        more={<p>The median is the forecast. The 80% range leaves out the lowest and the highest tenth. A probability from 2,000 simulated years is itself uncertain by about one point.</p>}>
        <p>All of this happens 2,000 times, each time with different luck. Then the model only has to count.</p>
        <p>If an artist finishes first in 1,080 of 2,000 simulated years, the chance is 54%. The middle year is the projection, and the spread of the others is the range.</p>
      </Chapter>
      <Chapter n={6} title="Testing the forecast" drawing={tested ? <Tested e={tested} /> : <p className={s.quiet}>The test results are not available just now.</p>}
        more={<><p>Settings are compared by the CRPS, a score that punishes being wrong and being vague. All settings about as good as the best one are kept: {level && shares ? `now ${level.kept} of ${level.of} for how much and ${shares.kept} of ${shares.of} for who` : 'usually several'}.</p>{held && <p>The projected top ten artists landed inside their 80% ranges {held} of the time.</p>}</>}>
        <p>The model forecasts months that are already over, with only what was known at the time. It has to beat simple guesses, or it is not published.</p>
        {tested && <p>Its average error is {(tested.errors.model * 100).toFixed(1)}% of the year’s total, against {(tested.errors.daily_average * 100).toFixed(1)}% for carrying on at the daily average. Its 80% ranges held the truth in {pct(tested.inside_range)} of {tested.tested} tests.</p>}
      </Chapter>
    </div>
  )
}

function Chapter({ n, title, children, more, drawing }: { n: number; title: string; children: ReactNode; more: ReactNode; drawing: ReactNode }) {
  return (
    <section className={s.chapter} aria-labelledby={`chapter-${n}`}>
      <div className={s.chapterText}>
        <p className={s.number}>{String(n).padStart(2, '0')}</p>
        <h2 id={`chapter-${n}`}>{title}</h2>
        {children}
        <details className={s.more}><summary>In more detail</summary>{more}</details>
      </div>
      <div className={s.drawing}>{drawing}</div>
    </section>
  )
}

const Example = ({ children = 'Illustrative example' }: { children?: ReactNode }) => <p className={s.example}>{children}</p>

function Slider({ label, value, min, max, step = 1, show, onChange }: { label: string; value: number; min: number; max: number; step?: number; show: string; onChange: (v: number) => void }) {
  return <label className={s.slide}><span>{label}<strong>{show}</strong></span><input type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={e => onChange(Number(e.target.value))} /></label>
}

const weight = (age: number, memory: number) => 0.5 ** (age / memory)

function Memory() {
  const [memory, setMemory] = useState(4), ages = Array.from({ length: 26 }, (_, a) => a)
  const sum = Array.from({ length: 156 }, (_, a) => weight(a, memory)).reduce((a, b) => a + b, 0), recent = ages.slice(0, 8).reduce((t, a) => t + weight(a, memory), 0) / sum
  return (
    <>
      <Example />
      <Plot title="Weight of each past week" summary={`With a half-life of ${memory} weeks, a week ${memory} weeks older counts half. The last eight weeks together have ${pct(recent)} of all weight.`}
        x={{ domain: [25.5, -0.5], ticks: [24, 20, 16, 12, 8, 4, 0], label: 'Weeks ago' }} y={{ domain: [0, 1.05], ticks: [0, 0.5, 1], label: 'Next to the latest week', format: pct }} height={260}>
        {c => <>
          {ages.map(a => <rect key={a} x={c.x(a) - 0.36 * Math.abs(c.x(1) - c.x(0))} width={0.72 * Math.abs(c.x(1) - c.x(0))} y={c.y(weight(a, memory))} height={c.y(0) - c.y(weight(a, memory))} fill={a <= memory ? ROLE.model : THEME.faint} />)}
          <line x1={c.x(memory)} x2={c.x(memory)} y1={c.y(0.5) - 26} y2={c.y(0.5) - 3} stroke={INK} /><text x={c.x(memory)} y={c.y(0.5) - 32} textAnchor="middle" fontSize={THEME.size.label} fill={INK} stroke={THEME.background} strokeWidth={4} paintOrder="stroke">half</text>
        </>}
      </Plot>
      <Slider label="Half-life" value={memory} min={2} max={16} show={`${memory} weeks`} onChange={setMemory} />
      <p className={s.reading}>The last eight weeks hold <strong>{pct(recent)}</strong> of all the weight.</p>
    </>
  )
}

/** Invented weeks, for when the archive has too few. */
const SOME_WEEKS: Week[] = [980, 1340, 760, 1510, 1220, 900, 1430, 1100, 640, 1280, 1050, 870].map((minutes, i) => ({ date: `2030-0${1 + Math.floor(i / 4)}-0${1 + 7 * (i % 4) % 9}`, minutes }))
const FUTURE = 8

function Bootstrap({ weeks, memory, drift }: { weeks: Week[]; memory: number; drift: number }) {
  const real = weeks.length === 12, past = real ? weeks : SOME_WEEKS
  // The first drawing is fixed, so that the server and the browser agree on it
  const [draw, setDraw] = useState(() => ({ picks: [10, 7, 11, 4, 9, 10, 2, 8], bumps: [0.05, -0.03, 0.09, 0.02, -0.1, 0.06, 0.08, -0.02] }))
  const [open, setOpen] = useState(2)
  const again = () => {
    const w = past.map((_, i) => weight(past.length - 1 - i, memory)), sum = w.reduce((a, b) => a + b, 0)
    const pick = () => { let r = Math.random() * sum; return Math.max(0, w.findIndex(v => (r -= v) <= 0)) }
    const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
    setDraw({ picks: Array.from({ length: FUTURE }, pick), bumps: Array.from({ length: FUTURE }, () => drift * normal()) })
  }
  const future = draw.picks.map((p, h) => { const level = Math.exp(draw.bumps.slice(0, h + 1).reduce((a, b) => a + b, 0)); return { from: p, level, minutes: past[p].minutes * level } })
  const top = Math.max(...past.map(w => w.minutes), ...future.map(w => w.minutes)) * 1.08, f = future[open]
  return (
    <>
      <Example>{real ? 'My last twelve weeks, and an example of how eight more are built from them' : 'Illustrative example'}</Example>
      <Plot title="Real weeks, and weeks built from them" summary={`The open future week copies ${num(past[f.from].minutes)} minutes and multiplies them by ${f.level.toFixed(2)}.`}
        x={{ domain: [-0.6, 19.6], ticks: [], label: 'Weeks' }} y={{ domain: [0, top], ticks: [0, Math.round(top / 2 / 100) * 100], label: 'Minutes', format: num }} height={300}
        legend={[{ name: 'Heard', color: ROLE.observed, mark: 'dot' }, { name: 'Simulated', color: ROLE.model, mark: 'dot' }]}>
        {c => {
          const w = 0.72 * (c.x(1) - c.x(0)), left = (i: number) => c.x(i) - w / 2, floor = c.y(0)
          const a = c.x(f.from), b = c.x(12 + open), high = Math.min(c.y(past[f.from].minutes), c.y(f.minutes)) - 6
          return <>
            {past.map((p, i) => <rect key={i} x={left(i)} width={w} y={c.y(p.minutes)} height={floor - c.y(p.minutes)} fill={ROLE.observed} opacity={i === f.from ? 1 : 0.32} />)}
            {future.map((p, h) => <rect key={h} x={left(12 + h)} width={w} y={c.y(p.minutes)} height={floor - c.y(p.minutes)} fill={ROLE.model} opacity={h === open ? 1 : 0.4} />)}
            <path d={`M${a} ${c.y(past[f.from].minutes) - 4}C${a} ${Math.max(4, high - 40)} ${b} ${Math.max(4, high - 40)} ${b} ${c.y(f.minutes) - 4}`} fill="none" stroke={INK} strokeWidth={THEME.line.axis} />
            <line x1={c.x(11.5)} x2={c.x(11.5)} y1={10} y2={floor} stroke={MUTED} strokeDasharray="3 4" />
            {future.map((_, h) => <rect key={h} x={left(12 + h) - 2} width={w + 4} y={0} height={floor} fill="transparent" onPointerEnter={() => setOpen(h)} onPointerDown={() => setOpen(h)} />)}
          </>
        }}
      </Plot>
      <p className={s.reading} aria-live="polite">Week {open + 1} copies {real ? `the week to ${day(past[f.from].date, { day: 'numeric', month: 'long' })}` : 'a past week'}: <strong>{num(past[f.from].minutes)}</strong> × {f.level.toFixed(2)} = <strong>{num(f.minutes)} minutes</strong></p>
      <div className={s.shuffle}><button type="button" className={s.button} onClick={again}>Build another eight weeks</button><button type="button" className={s.text} onClick={() => setOpen((open + 1) % FUTURE)}>Next week</button></div>
    </>
  )
}

function Preference({ pull }: { pull: [number, number] | null }) {
  const [left, setLeft] = useState('0.95'), usual = 0.05, now = 0.15, rho = Number(left)
  const at = (h: number, r = rho) => usual * Math.exp(Math.log(now / usual) * r ** h), weeks = Array.from({ length: 27 }, (_, h) => h)
  return (
    <>
      <Example>Illustrative example: an artist at 15% now, usually 5%, without surprises</Example>
      <Plot title="An obsession returns to usual" summary={`After 13 weeks the share is ${pct(at(13))}, after 26 weeks ${pct(at(26))}.`}
        x={{ domain: [0, 26], ticks: [0, 4, 8, 13, 17, 21, 26], label: 'Weeks from now' }} y={{ domain: [0, 0.18], ticks: [0, 0.05, 0.1, 0.15], label: 'Share of listening', format: pct }} height={280}
        legend={[{ name: 'Expected share', color: ROLE.model, mark: 'dashed' }, { name: 'Usual share', color: ROLE.reference, mark: 'line' }]}>
        {c => <>
          <line x1={c.x(0)} x2={c.x(26)} y1={c.y(usual)} y2={c.y(usual)} stroke={ROLE.reference} strokeWidth={THEME.line.baseline} />
          {[0.9, 0.95, 1].filter(r => r !== rho).map(r => <path key={r} d={line(weeks.map(h => [c.x(h), c.y(at(h, r))]))} fill="none" stroke={ROLE.reference} strokeWidth={1} strokeDasharray="2 4" />)}
          <path d={line(weeks.map(h => [c.x(h), c.y(at(h))]))} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
          <circle cx={c.x(0)} cy={c.y(now)} r={5} fill={ROLE.observed} /><text x={c.x(0) + 12} y={c.y(now) - 8} fontSize={THEME.size.label} fill={INK}>15% now</text>
          <circle cx={c.x(13)} cy={c.y(at(13))} r={4.5} fill={ROLE.model} stroke={THEME.background} strokeWidth={1.5} /><text x={c.x(13)} y={c.y(at(13)) - 12} textAnchor="middle" fontSize={THEME.size.label} fill={INK} stroke={THEME.background} strokeWidth={4} paintOrder="stroke">{(at(13) * 100).toFixed(1)}% after 13 weeks</text>
        </>}
      </Plot>
      <div className={s.pickRow}><span>Left after each week</span><Choice label="Part of the distance left after a week" value={left} onChange={setLeft} options={[['0.9', '90%'], ['0.95', '95%'], ['1', '100%']]} /></div>
      {pull && <p className={s.reading}>The model keeps {pull[0] === pull[1] ? `${pct(pull[0])}` : `values from ${pct(pull[0])} to ${pct(pull[1])}`} at the moment, because they forecast my past best.</p>}
    </>
  )
}

function Equation() {
  const [minutes, setMinutes] = useState(800), [share, setShare] = useState(15)
  return (
    <>
      <Example />
      <div className={s.equation} aria-live="polite">
        <div><strong>{num(minutes)}</strong><span>minutes in a week</span></div><b aria-label="times">×</b>
        <div><strong>{share}%</strong><span>share of an artist</span></div><b aria-label="equals">=</b>
        <div><strong>{num(minutes * share / 100)}</strong><span>minutes of that artist</span></div>
      </div>
      <div className={s.block} aria-hidden style={{ height: 40 + minutes / 1600 * 90 }}><i style={{ width: `${share}%`, background: CONTENDERS[0] }} /></div>
      <p className={s.small}>The height is the week, the coloured part is the artist.</p>
      <Slider label="Minutes in the week" value={minutes} min={200} max={1600} step={50} show={num(minutes)} onChange={setMinutes} />
      <Slider label="Share of the artist" value={share} min={1} max={50} show={`${share}%`} onChange={setShare} />
    </>
  )
}

/** 200 dots for 2,000 years: ten each. */
function Counting() {
  const dots = useMemo(() => Array.from({ length: 200 }, (_, i) => (i < 108 ? 0 : i < 156 ? 1 : i < 182 ? 2 : -1)), [])
  const rows: Array<[string, number, string]> = [['Artist A', 1080, CONTENDERS[0]], ['Artist B', 480, CONTENDERS[1]], ['Artist C', 260, CONTENDERS[2]], ['Anyone else', 180, THEME.faint]]
  return (
    <>
      <Example>Illustrative example. Each dot stands for ten simulated years, in the colour of its winner</Example>
      <svg viewBox="0 0 500 162" className={s.count} role="img" aria-label="Of 2,000 simulated years, Artist A wins 1,080, Artist B 480, Artist C 260 and others 180.">
        {dots.map((g, i) => <circle key={i} cx={10 + (i % 25) * 20} cy={10 + Math.floor(i / 25) * 20} r={7} fill={g < 0 ? THEME.faint : CONTENDERS[g]} />)}
      </svg>
      <ul className={s.counted}>{rows.map(([name, n, color]) => <li key={name}><i style={{ background: color }} />{name}<span>{num(n)} ÷ 2,000</span><strong>{pct(n / 2000)}</strong></li>)}</ul>
    </>
  )
}

function Tested({ e }: { e: Evaluations['forecast'] }) {
  const rows = ([['This model', 'model'], ['The last eight weeks', 'last_8_weeks'], ['The daily average', 'daily_average'], ['Last year’s same weeks', 'seasonal']] as const).map(([name, k]) => ({ name, v: e.errors[k] })), top = Math.max(...rows.map(r => r.v)), inside = Math.round(e.inside_range * e.tested)
  return (
    <>
      <Example>Real results: {e.tested} forecasts of {e.years.join(' and ')}, replayed</Example>
      <h3 className={s.h3}>Average error in the year’s total</h3>
      <ul className={s.errors} style={{ marginTop: 12 }}>{rows.map((r, i) => <li key={r.name}>{r.name}<i style={{ width: `${r.v / top * 100}%`, background: i ? THEME.faint : ROLE.model }} /><strong>{(r.v * 100).toFixed(1)}%</strong></li>)}</ul>
      <h3 className={s.h3} style={{ marginTop: 36 }}>Did its 80% range hold the truth?</h3>
      <div className={s.held} role="img" aria-label={`${inside} of ${e.tested} forecasts did`}>{Array.from({ length: e.tested }, (_, i) => <i key={i} data-in={i < inside} />)}</div>
      <p className={s.small}>One square for each forecast. Filled: yes, {inside} of {e.tested}. A perfect 80% range would hold it in about {Math.round(e.tested * 0.8)}.</p>
    </>
  )
}
