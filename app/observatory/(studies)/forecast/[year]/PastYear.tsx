import Link from 'next/link'
import { ended } from '@/analytics/site/observatory/forecast'
import { day, num } from '@/app/observatory/parts'
import type { Season } from '../data'
import { Moves } from '../ForecastView'
import { Face, Section } from '../pieces'
import { chance, dateOf, movesOf, origin } from '../words'
import s from '../forecast.module.css'

/** The front page of a finished year: how it ended, and the way the forecasts went there. */
export function PastYear({ season: { year: y, outcome: o } }: { season: Season }) {
  const last = y.forecasts[y.forecasts.length - 1], base = `/observatory/forecast/${y.year}`
  const five = o ? Object.entries(o.artists).filter(([, [rank]]) => rank <= 5).sort((a, b) => a[1][0] - b[1][0]) : []
  const winner = five[0]?.[0]
  // From when on the winner was the favourite, without a break
  const lead = y.forecasts.map(f => f.artists.reduce((a, b) => (b.first > a.first ? b : a), f.artists[0])?.id), lost = lead.findLastIndex(id => id !== winner), since = y.forecasts[lost + 1]
  return (
    <>
      <div className={s.opening}>
        <div>
          <p className={s.label}>{!o ? 'LAST PROJECTION' : o.complete ? `${y.year} ENDED AT` : `HEARD BY ${day(o.until, { day: 'numeric', month: 'long' }).toUpperCase()}`}</p>
          <p className={s.hero}>{num(o ? o.total : last.total.estimate)}</p>
          <p>minutes. The last forecast, of {dateOf(last, y.year)}, said {num(last.total.estimate)}, with a range from {num(last.total.low)} to {num(last.total.high)}.</p>
          <p className={s.small}>{origin(last)}.</p>
        </div>
        {o && winner && (
          <div>
            <h2 className={s.h3}>{o.complete ? 'The final top five' : 'The top five'}</h2>
            <ol className={s.final5}>{five.map(([id, [rank, amount]]) => <li key={id}><b>{rank}</b><Face who={o.names.artists[id] ?? y.names.artists[id]} kind="artists" size={44} /><span>{(o.names.artists[id] ?? y.names.artists[id])?.name}</span><strong>{num(amount)}</strong></li>)}</ol>
            {since && <p className={s.small}>{o.names.artists[winner]?.name} had been the favourite since {dateOf(since, y.year)}, then with a chance of {chance(since.artists.find(r => r.id === winner)!.first)}.</p>}
          </div>
        )}
      </div>
      <Moves year={y.year} moves={movesOf(y)} became={o?.complete ? o.total : undefined} record={`${base}/record`} />
      <Section id="more" title={`More of ${y.year}`}>
        <ul className={s.doors}>
          <li><Link href={`${base}/race`}>The Race</Link><span>Every chance, week by week.</span></li>
          <li><Link href={`${base}/simulator`}>Simulator</Link><span>The simulated years of each month end.</span></li>
          <li><Link href={`${base}/record`}>Track Record</Link><span>Each forecast, held against the end.{o && ` The last top ten had ${last.artists.filter(r => r.place <= 10 && (ended(o, 'artists', r.id).rank ?? 99) <= 10).length} of 10 artists right.`}</span></li>
        </ul>
      </Section>
    </>
  )
}
