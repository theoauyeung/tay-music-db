import Link from 'next/link'
import type { Requirement } from '@/analytics/site/observatory/readiness'
import { Figure, INK, IVORY, MUTED, RULE } from './parts'
import type { Study } from './studies'
import s from './observatory.module.css'

// The frames below are drawn without any data in them: empty axes, never a
// made-up curve. Finished designs with sample data live on the preview page.

const text = { fontSize: 12, fill: MUTED }

function ObsessionFrame() {
  return (
    <svg viewBox="0 0 680 240" role="img" aria-label="Empty timeline with four stages: discovery, peak, decline, return">
      {['Discovery', 'Peak', 'Decline', 'Return'].map((n, i) => (
        <g key={n}><line x1={170 * i + 0.5} x2={170 * i + 0.5} y1={24} y2={210} stroke={RULE} /><text x={170 * i + 8} y={36} {...text}>{n}</text></g>
      ))}
      <line x1={0} x2={680} y1={210} y2={210} stroke={INK} />
      <text x={0} y={230} {...text}>First play</text><text x={680} y={230} textAnchor="end" {...text}>Weeks since</text>
    </svg>
  )
}

function UniverseFrame() {
  return (
    <svg viewBox="0 0 1120 300" role="img" aria-label="Empty map: no connections have been drawn yet">
      {[70, 150, 250, 370, 510].map(r => <ellipse key={r} cx={560} cy={150} rx={r} ry={r * 0.28} fill="none" stroke={RULE} />)}
      <circle cx={560} cy={150} r={5} fill="none" stroke={INK} />
      <text x={560} y={180} textAnchor="middle" {...text} stroke={IVORY} strokeWidth={6} paintOrder="stroke">No connections drawn yet</text>
    </svg>
  )
}

function ForecastFrame({ today }: { today: string }) {
  const start = Date.parse(`${today.slice(0, 4)}-01-01`), end = Date.parse(`${Number(today.slice(0, 4)) + 1}-01-01`)
  const x = (Date.parse(today) - start) / (end - start) * 680
  const late = x > 520
  return (
    <svg viewBox="0 0 680 240" role="img" aria-label="Empty year, January to December, with today marked">
      {['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'].map((m, i) => <text key={i} x={(i + 0.5) * 680 / 12} y={230} textAnchor="middle" {...text}>{m}</text>)}
      {[60, 110, 160].map(y => <line key={y} x1={0} x2={680} y1={y} y2={y} stroke={RULE} />)}
      <line x1={0} x2={680} y1={210} y2={210} stroke={INK} />
      <line x1={x} x2={x} y1={24} y2={210} stroke={INK} />
      <text x={late ? x - 8 : x + 8} y={36} textAnchor={late ? 'end' : 'start'} {...text}>Today</text>
    </svg>
  )
}

function StatesFrame() {
  return (
    <svg viewBox="0 0 1120 170" role="img" aria-label="Empty lanes, one for each state still to be found">
      {[0, 1, 2, 3].map(i => (
        <g key={i}>
          <text x={0} y={30 + i * 38} {...text}>Unnamed</text>
          <line x1={170} x2={1120} y1={26 + i * 38} y2={26 + i * 38} stroke={RULE} />
        </g>
      ))}
    </svg>
  )
}

function Progress({ rows, rule }: { rows: Requirement[] | null; rule: string }) {
  return (
    <div className={s.progress}>
      <h3 className={s.label}>COLLECTED SO FAR</h3>
      {rows ? (
        <dl>
          {rows.map(r => (
            <div key={r.metric}>
              <dt>{r.label}</dt>
              <dd><strong>{r.have.toLocaleString('en-US')}</strong> of about {r.need.toLocaleString('en-US')}</dd>
              <div className={s.meter} aria-hidden><span style={{ width: `${Math.min(100, r.have / r.need * 100)}%` }} /></div>
            </div>
          ))}
        </dl>
      ) : <p>The counts could not be loaded just now.</p>}
      <p><strong>Then it has to pass a test.</strong> {rule}</p>
      <p>The amounts needed are provisional, and an imported Spotify history counts towards them. Reaching them starts the testing of a model; it does not publish one.</p>
    </div>
  )
}

/** Empty axes for a study, without any data in them. */
export function EmptyFrame({ feature, today }: { feature: Study['feature']; today: string }) {
  return feature === 'obsession_analysis' ? <ObsessionFrame />
    : feature === 'musical_universe' ? <UniverseFrame />
      : feature === 'wrapped_forecast' ? <ForecastFrame today={today} /> : <StatesFrame />
}

export function EmptyStudy({ study, rows, rule, today }: { study: Study; rows: Requirement[] | null; rule: string; today: string }) {
  const wide = study.feature === 'musical_universe' || study.feature === 'listening_states'
  const words = (
    <div className={s.words}>
      <h3 className={s.label}>WHAT IT WILL SHOW</h3><p>{study.reveals}</p>
      <h3 className={s.label}>WHY IT NEEDS MORE HISTORY</h3><p>{study.why}</p>
      <p><Link href={`/observatory/preview#${study.anchor}`} className={s.link}>See the design with sample data</Link></p>
    </div>
  )
  const figure = <Figure caption="AWAITING DATA"><div className={wide ? s.frameWide : s.frame}><EmptyFrame feature={study.feature} today={today} /></div></Figure>
  return wide
    ? <>{figure}<div className={s.emptyPair}>{words}<Progress rows={rows} rule={rule} /></div></>
    : <div className={study.feature === 'wrapped_forecast' ? `${s.emptyPair} ${s.flip}` : s.emptyPair}><div>{words}</div><div>{figure}<Progress rows={rows} rule={rule} /></div></div>
}
