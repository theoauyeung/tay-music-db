import { isMonthEnd } from '@/analytics/site/observatory/forecast'
import { opening, readSeason, readWaiting, type Season } from './data'
import { Head } from './pieces'
import { RaceView } from './race/RaceView'
import { TimeMachine } from './record/TimeMachine'
import { SimulatorView } from './simulator/SimulatorView'
import { Waiting } from './Waiting'
import { isEve } from './words'
import s from './forecast.module.css'

/** The pages that every year has. Without `year` they show this one. */
export interface Of { year?: number }
const labelOf = (season: Season | null) => `YEAR-END FORECAST${season ? ` ${season.year.year}` : ''}`

export async function Race({ year }: Of) {
  const until = year ? null : await readWaiting()
  if (until) return <Waiting until={until} page="/race" />
  const season = await readSeason(year)
  return (
    <article className={s.article}>
      <Head label={labelOf(season)} title="The race to number one." line={season?.past ? `Who was going to finish ${season.year.year} first, and how the chances moved.` : 'Who finishes the year first, and how the chances have moved.'} />
      {season ? <RaceView key={season.year.year} opening={opening(season)} /> : <p className={s.quiet}>The race begins with the first forecast of the year.</p>}
    </article>
  )
}

export async function Simulator({ year }: Of) {
  const until = year ? null : await readWaiting()
  if (until) return <Waiting until={until} page="/simulator" />
  const season = await readSeason(year), given = season && choices(season)
  return (
    <article className={s.article}>
      <Head label={labelOf(season)} title="Two thousand possible years." line="The forecast is a count over simulated years. Here they can be opened one by one, and changed." />
      {given ? <SimulatorView key={given.year} {...given} /> : <p className={s.quiet}>There are no simulated years yet.</p>}
    </article>
  )
}

export async function Record({ year }: Of) {
  const until = year ? null : await readWaiting()
  if (until) return <Waiting until={until} page="/record" />
  const season = await readSeason(year)
  return (
    <article className={s.article}>
      <Head label={labelOf(season)} title="What it said, and what happened." line="Go back to any earlier forecast and hold it against the year that followed." />
      {season ? <TimeMachine key={season.year.year} opening={opening(season)} /> : <p className={s.quiet}>No earlier forecasts are stored yet.</p>}
    </article>
  )
}

/** Forecasts whose simulated years are kept. When the newest is as good as decided, the page opens on the last open one. */
function choices({ year, leaders, past }: Season) {
  // The file of the newest forecast is replaced by the next one, so a finished year has its month ends only
  const newest = past ? null : year.forecasts.at(-1)!, kept = year.forecasts.filter(f => f === newest || isMonthEnd(f.as_of))
  if (!kept.length) return null
  const last = kept.at(-1)!, lead = (f: typeof last) => Math.max(...f.artists.map(r => r.first)), decided = lead(last) > 0.95
  const first = decided ? kept.filter(f => lead(f) < 0.6 && !isEve(f, year.year)).at(-1) ?? last : last
  return {
    year: year.year, names: year.names.artists, leaders: leaders.artists, decided, past, opening: first.as_of,
    // The date is part of the address, so that no copy of last week's file is served under the same one
    dates: kept.map(f => ({ as_of: f.as_of, how: f.how, made_on: f.made_on, file: f === newest ? `current&as_of=${f.as_of}` : f.as_of })),
  }
}
