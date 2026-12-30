import Link from 'next/link'
import type { Results } from '@/analytics/site/observatory/schemas'
import { Miniature } from '@/app/observatory/Miniature'
import { dayIndex, num, pct } from '@/app/observatory/parts'
import { statusOf } from '@/app/observatory/StudyPage'
import { numberOf, pathOf, studyOf } from '@/app/observatory/studies'
import { THEME } from '@/app/research/theme'
import type { Season, Waiting } from './data'
import { Face } from './pieces'
import { chance, colorIn } from './words'
import s from './forecast.module.css'

/** The Forecast on the overview of the Observatory, above the other studies: the total, its path, and the race so far. */
export function ForecastFeature({ results, season, waiting, today }: { results: Results; season: Season | null; waiting: Waiting | null; today: string }) {
  const study = studyOf('forecast'), e = results.wrapped_forecast, t = e?.result.projected_minutes
  // In January the year before stays on show, with how it ended
  const over = waiting && season?.outcome?.complete ? season.outcome : null
  const race = season && e && season.year.year === e.result.year ? season : null, year = race?.year
  return (
    <article className={s.feature}>
      <div className={s.featureTop}>
        <div>
          <p className={s.label}>{numberOf(study)} / {study.field.toUpperCase()}</p>
          <h2><Link href={pathOf(study)}>{study.title}</Link></h2>
          <p className={s.featureText}>{study.summary}</p>
          {waiting && <p className={s.featureText} style={{ marginTop: 12 }}><strong>{waiting.year} {waiting.opened ? 'is about to open.' : 'opens on 1 February.'}</strong> Until then, this is how {waiting.previous} went.</p>}
          {over && <p className={s.featureTotal}><strong>{num(over.total)}</strong><span>minutes in {over.year}{t && `; the last forecast said ${num(t.estimate)}`}</span></p>}
          {!over && e && t && <p className={s.featureTotal}><strong>{num(t.estimate)}</strong><span>minutes projected for {e.result.year}; {pct(t.level)} of simulated years between {num(t.low)} and {num(t.high)}</span></p>}
        </div>
        <div><Miniature study={study} results={results} today={today} /></div>
      </div>
      {race && year && race.leaders.artists.length > 0 && (
        <div className={s.featureRace}>
          <p>Chance of finishing {year.year} as number one{year.forecasts.length > 1 && (waiting ? ', through the year' : ', now and through the year')}</p>
          <ul>{race.leaders.artists.map(id => {
            const of = year.forecasts.map(f => ({ x: dayIndex(f.as_of), p: f.artists.find(r => r.id === id)?.first ?? 0 })), from = of[0].x, to = Math.max(from + 1, of[of.length - 1].x)
            return (
              <li key={id}>
                <Face who={year.names.artists[id]} kind="artists" size={56} />
                <span>{year.names.artists[id]?.name}<strong>{chance(of[of.length - 1].p)}</strong></span>
                {of.length > 1 && <svg viewBox="0 0 240 44" preserveAspectRatio="none" aria-hidden>
                  <line x1={0} x2={240} y1={43.5} y2={43.5} stroke={THEME.rule} vectorEffect="non-scaling-stroke" />
                  <polyline points={of.map(v => `${((v.x - from) / (to - from) * 240).toFixed(1)},${(42 - v.p * 39).toFixed(1)}`).join(' ')} fill="none" stroke={colorIn(race.leaders.artists, id)} strokeWidth={THEME.line.data} vectorEffect="non-scaling-stroke" />
                </svg>}
              </li>
            )
          })}</ul>
        </div>
      )}
      <p className={s.featureFoot}><b aria-hidden>Open the forecast</b><span>{statusOf(e)}</span></p>
    </article>
  )
}
