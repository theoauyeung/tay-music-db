'use client'

import { useMemo, useState } from 'react'
import { NO_CHANGE, openScenario, type Name, type Plan, type ScenarioFile } from '@/analytics/site/observatory/forecast'
import { Choice, num } from '@/app/observatory/parts'
import { THEME } from '@/app/research/theme'
import { Face, Failed, Moved, Pick, Section, useFile } from '../pieces'
import { chance, colorIn } from '../words'
import s from '../forecast.module.css'

const length = (days: number, last: boolean) => (last ? `Rest of the year (${days} days)` : days === 28 ? 'Four weeks' : days === 91 ? 'Three months' : 'Six months')

/** The controls. Artists by ID, so that a choice survives another date. */
interface Wish { span: string; volume: number; extra: string; minutes: number; from: string; to: string; part: number; stop: string; spread: 'lost' | 'spread' }
const NOTHING: Wish = { span: 'last', volume: 0, extra: '', minutes: 20, from: '', to: '', part: 50, stop: '', spread: 'lost' }

export function ScenarioRoom({ file, names, leaders, year }: { file: string; names: Record<string, Name>; leaders: string[]; year: number }) {
  const { data: f, loading, failed, retry } = useFile<ScenarioFile>(`scenario=${file}`)
  const project = useMemo(() => f && openScenario(f), [f]), official = useMemo(() => project?.(NO_CHANGE), [project])
  const [w, setW] = useState(NOTHING), change = (x: Partial<Wish>) => setW({ ...w, ...x })
  const at = (id: string) => f?.ids.indexOf(id) ?? -1
  const span = !f ? 0 : w.span === 'last' ? f.days.length - 1 : Math.max(0, f.days.indexOf(Number(w.span)) < 0 ? f.days.length - 1 : f.days.indexOf(Number(w.span)))
  const plan: Plan = {
    span, volume: w.volume / 100,
    extra: at(w.extra) >= 0 && w.minutes ? { who: at(w.extra), minutes: w.minutes } : null,
    move: at(w.from) >= 0 && at(w.to) >= 0 && w.from !== w.to && w.part ? { from: at(w.from), to: at(w.to), part: w.part / 100 } : null,
    stop: at(w.stop) >= 0 ? { who: at(w.stop), spread: w.spread === 'spread' } : null,
  }
  const changed = !!(plan.volume || plan.extra || plan.move || plan.stop), key = JSON.stringify(plan)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the plan
  const scenario = useMemo(() => project?.(plan), [project, key])
  const people = f && official ? official.artists.map(a => f.ids[a.n]) : []
  const options = (none: string) => <><option value="">{none}</option>{people.map(id => <option key={id} value={id}>{names[id]?.name ?? 'Unknown'}</option>)}</>

  return (
    <Section id="scenario" title="The Scenario Room" lead="What if I listened differently from here on? Every change is made inside each of the 2,000 simulated years, and all of them are ranked again.">
      {failed ? <Failed retry={retry} /> : f && f.year !== year ? <Moved /> : !f || !official || !scenario ? <p className={s.quiet} role="status">Loading the simulated years…</p> : (
        <div className={s.scenario} data-loading={loading}>
          <form className={s.levers} onSubmit={e => e.preventDefault()}>
            <fieldset><legend>For how long</legend>
              <Pick label="The change lasts" value={f.days[span]} onChange={v => change({ span: Number(v) === f.days[f.days.length - 1] ? 'last' : v })}>{f.days.map((d, i) => <option key={d} value={d}>{length(d, i === f.days.length - 1)}</option>)}</Pick>
            </fieldset>
            <fieldset><legend>Listen more or less <em>Changes the total</em></legend>
              <Slide label="All listening" value={w.volume} min={-60} max={100} step={5} show={v => (v ? `${v > 0 ? '+' : '−'}${Math.abs(v)}%` : 'as forecast')} onChange={volume => change({ volume })} />
            </fieldset>
            <fieldset><legend>Add time for one artist <em>Extra listening</em></legend>
              <Pick label="Artist" value={w.extra} onChange={extra => change({ extra })}>{options('Nobody')}</Pick>
              {w.extra && <Slide label="Every day" value={w.minutes} min={0} max={90} step={5} show={v => `+${v} min`} onChange={minutes => change({ minutes })} />}
            </fieldset>
            <fieldset><legend>Swap one for another <em>Same total</em></legend>
              <Pick label="Less of" value={w.from} onChange={from => change({ from })}>{options('Nobody')}</Pick>
              {w.from && <Pick label="More of" value={w.to} onChange={to => change({ to })}>{options('Choose')}</Pick>}
              {w.from && w.to && (w.from === w.to ? <p className={s.small}>Choose two different artists.</p> : <Slide label="Part that moves" value={w.part} min={0} max={100} step={10} show={v => `${v}%`} onChange={part => change({ part })} />)}
            </fieldset>
            <fieldset><legend>Stop listening to someone</legend>
              <Pick label="Artist" value={w.stop} onChange={stop => change({ stop })}>{options('Nobody')}</Pick>
              {w.stop && <Choice label="Their time" value={w.spread} onChange={spread => change({ spread })} options={[['lost', 'Listen less'], ['spread', 'Play others instead']]} />}
            </fieldset>
            <button type="button" className={s.button} disabled={!changed} onClick={() => setW(NOTHING)}>Back to the forecast</button>
          </form>
          <Outcome f={f} official={official} scenario={scenario} changed={changed} names={names} leaders={leaders} />
        </div>
      )}
      <p className={s.small}>A thought experiment. It never changes the official forecast. After the change ends, each simulated year goes on as it would have: the model does not guess whether a new habit would stick. Artists only, because songs are simulated separately, in plays.</p>
    </Section>
  )
}

function Slide({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; onChange: (v: number) => void }) {
  return <label className={s.slide}><span>{label}<strong>{show(value)}</strong></span><input type="range" min={min} max={max} step={step} value={value} aria-valuetext={show(value)} onChange={e => onChange(Number(e.target.value))} /></label>
}

function Outcome({ f, official, scenario, changed, names, leaders }: { f: ScenarioFile; official: ReturnType<ReturnType<typeof openScenario>>; scenario: ReturnType<ReturnType<typeof openScenario>>; changed: boolean; names: Record<string, Name>; leaders: string[] }) {
  const was = new Map(official.artists.map(a => [a.n, a])), more = scenario.total.estimate - official.total.estimate
  // The new top ten, and whoever fell out of the old one
  const rows = scenario.artists.filter(a => a.place <= 10 || was.get(a.n)!.place <= 10)
  return (
    <div className={s.outcome} data-changed={changed} aria-live="polite">
      <p className={s.stamp}>{changed ? 'Hypothetical scenario' : 'The forecast, unchanged'}</p>
      <dl className={s.totals}>
        <div><dt>Forecast</dt><dd>{num(official.total.estimate)}</dd><dd>{num(official.total.low)} to {num(official.total.high)} minutes</dd></div>
        <div><dt>Scenario</dt><dd>{changed ? num(scenario.total.estimate) : '–'}</dd><dd>{!changed ? 'Change something to begin' : Math.abs(more) < 1 ? 'The same total, divided differently' : `${more > 0 ? '+' : '−'}${num(Math.abs(more))} minutes`}</dd></div>
      </dl>
      <table className={s.versus}>
        <thead><tr><th scope="col">Place</th><th scope="col"><span className={s.sr}>Artist</span></th><th scope="col">Chance of first</th><th scope="col">Top five</th><th scope="col">Minutes</th></tr></thead>
        <tbody>{rows.map(a => {
          const o = was.get(a.n)!, id = f.ids[a.n], up = o.place - a.place
          return (
            <tr key={a.n}>
              <td className={s.place}>{a.place}{changed && up !== 0 && <small>{up > 0 ? `▲ ${up}` : `▼ ${-up}`}</small>}</td>
              <th scope="row"><span className={s.name}><Face who={names[id]} kind="artists" size={32} /><span className={s.who}>{names[id]?.name ?? 'Unknown'}</span></span></th>
              <td><span className={s.pair} aria-hidden><i style={{ width: `${o.first * 100}%`, background: THEME.faint }} />{changed && <i style={{ width: `${a.first * 100}%`, background: colorIn(leaders, id) === THEME.faint ? THEME.ink : colorIn(leaders, id) }} />}</span><strong>{chance(a.first)}</strong>{changed && <small>{chance(a.first) !== chance(o.first) ? `was ${chance(o.first)}` : ''}</small>}</td>
              <td><strong>{chance(a.top5)}</strong>{changed && <small>{chance(a.top5) !== chance(o.top5) ? `was ${chance(o.top5)}` : ''}</small>}</td>
              <td><strong>{num(a.range.estimate)}</strong>{changed && <small>{Math.abs(a.range.estimate - o.range.estimate) >= 1 ? `was ${num(o.range.estimate)}` : ''}</small>}</td>
            </tr>
          )
        })}</tbody>
      </table>
      <p className={s.small}>{changed ? 'Grey bar: the forecast. Coloured bar: the scenario.' : 'Projected order and chances before any change.'}</p>
    </div>
  )
}
