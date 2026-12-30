'use client'

import { useState } from 'react'
import type { ArchetypesResult } from '@/analytics/site/observatory/schemas'
import { DataTable, num, pct } from '@/app/observatory/parts'
import { Plot } from '@/app/research/Plot'
import { Evolution } from './Evolution'
import { Music } from './Music'
import { colorOf, Donut, Legend, Section, YearChoice, yearsOf } from './pieces'
import { SessionExplorer } from './SessionExplorer'
import { covers, FEW, list, monthName, nameOf, observations } from './words'
import o from '@/app/observatory/observatory.module.css'
import s from './states.module.css'

/** `explorer`: whether single sessions can be looked up. Not on the design preview, whose sessions do not exist. */
export function StatesView({ result: r, explorer = true }: { result: ArchetypesResult; explorer?: boolean }) {
  const years = yearsOf(r.periods)
  const [id, setId] = useState(years[years.length - 1]?.id ?? 'all')
  const all = r.periods.find(p => p.id === 'all'), p = r.periods.find(x => x.id === id) ?? all
  if (!all || !p || !all.sessions) return <p className={o.empty}>There are no sessions to describe yet.</p>
  const choice = <YearChoice periods={r.periods} value={p.id} onChange={setId} />
  return (
    <>
      <Section number={1} title="My listening fingerprint" aside={choice}
        lead="How much of each archetype is in an average session. Every session counts once, however long it was, so these weights are neither listening time nor numbers of sessions.">
        <Fingerprint result={r} period={p} />
      </Section>
      <Section number={2} title="The anatomy of a session" aside={explorer && choice}
        lead="Behind every average are single sessions. None of them is given a label: each is a mixture.">
        {explorer ? <SessionExplorer key={p.id} archetypes={r.archetypes} features={r.definition.features} years={p.id === 'all' ? years.map(y => y.id) : [p.id]} />
          : <p className={s.quiet}>Single sessions can only be opened on the real page.</p>}
      </Section>
      <Section number={3} title="The music behind the behavior" aside={choice}
        lead="What takes up more of an archetype’s listening time than of the period as a whole. The biggest favorites are left out when they are played the same way everywhere.">
        <Music result={r} period={p} />
      </Section>
      <Section number={4} title="The evolution of listening behavior" lead="All years side by side, whichever year is selected above.">
        <Evolution result={r} />
      </Section>
    </>
  )
}

function Fingerprint({ result: r, period: p }: { result: ArchetypesResult; period: ArchetypesResult['periods'][number] }) {
  const shares = p.shares.map(x => x.share)
  return (
    <>
      <div className={s.fingerprint}>
        <Donut archetypes={r.archetypes} shares={shares}><strong>{p.id === 'all' ? 'All time' : p.id}</strong><span>average weights</span></Donut>
        <div>
          <ul className={s.bars}>
            {r.archetypes.map((a, j) => (
              <li key={a.archetype_id}>
                <span>{a.label}<em>{a.description}</em></span>
                <span className={s.bar}><i style={{ width: `${shares[j] * 100}%`, background: colorOf(a) }} /></span>
                <strong>{(shares[j] * 100).toFixed(1)}%</strong>
                <small>{pct(p.shares[j].low)} to {pct(p.shares[j].high)}</small>
              </li>
            ))}
          </ul>
          <p className={s.small}>The ranges show how much the average could differ by chance (95%), judged from the differences between weeks.</p>
          <dl className={s.pair}>
            <div><dt>Eligible sessions</dt><dd>{num(p.sessions)}</dd><dd>{covers(p)}{p.partial && ', not the whole year'}</dd></div>
            <div><dt>Album sessions</dt><dd>{(p.album_sessions / p.sessions * 100).toFixed(1)}%</dd><dd>{num(p.album_sessions)} {p.album_sessions === 1 ? 'session was' : 'sessions were'} mostly an album in order, counted directly</dd></div>
          </dl>
        </div>
      </div>
      <ul className={s.observations}>{observations(r, p).map(x => <li key={x}>{x}</li>)}</ul>
      <Months result={r} id={p.id} title={`Month by month, ${nameOf(p)}`} />
    </>
  )
}

function Months({ result: r, id, title }: { result: ArchetypesResult; id: string; title: string }) {
  const everything = id === 'all', found = new Map(r.months.map(m => [m.month, m]))
  const first = r.months[0].month, last = r.months[r.months.length - 1].month, slots: string[] = []
  if (everything) for (let [y, m] = first.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++) slots.push(`${y}-${String(m).padStart(2, '0')}`)
  else for (let m = 1; m <= 12; m++) slots.push(`${id}-${String(m).padStart(2, '0')}`)
  const shown = slots.flatMap((m, i) => { const x = found.get(m); return x ? [{ ...x, i }] : [] })
  const few = shown.filter(m => m.sessions < FEW).map(m => monthName(m.month)), none = slots.filter(m => !found.has(m)).map(m => monthName(m))
  const ticks = everything ? slots.flatMap((m, i) => (i === 0 || m.endsWith('-01') ? [i] : [])) : slots.map((_, i) => i)
  return (
    <div className={s.gap}>
      <Plot title={title} height={260} summary={`Average weights in each month. ${shown.map(m => `${monthName(m.month)}: ${r.archetypes.map((a, j) => `${a.label} ${pct(m.shares[j])}`).join(', ')}`).join('. ')}.`}
        x={{ domain: [-0.5, slots.length - 0.5], ticks, label: '', format: i => (everything ? slots[i].slice(0, 4) : monthName(slots[i], 'short')) }}
        y={{ domain: [0, 1], ticks: [0, 0.5, 1], label: 'Average weight in a session', format: pct }}>
        {({ x, y }) => {
          const w = Math.min(56, (x(1) - x(0)) * 0.78)
          return shown.flatMap(m => m.shares.map((v, j) => {
            const under = m.shares.slice(0, j).reduce((a, b) => a + b, 0)
            return <rect key={`${m.month}${j}`} x={x(m.i) - w / 2} y={y(Math.min(1, under + v))} width={w} height={Math.max(0, y(under) - y(under + v) - 1.5)} fill={colorOf(r.archetypes[j])} opacity={m.sessions < FEW ? 0.45 : 1}><title>{`${monthName(m.month)}, ${r.archetypes[j].label}: ${pct(v)} (${m.sessions} sessions)`}</title></rect>
          }))
        }}
      </Plot>
      <Legend archetypes={r.archetypes} />
      <p className={s.small}>{few.length > 0 && `Paler: fewer than ${FEW} sessions (${list(few)}). `}{none.length > 0 && `No sessions to describe: ${list(none)}.`}</p>
      <DataTable title="The figures by month" head={['Month', 'Sessions', ...r.archetypes.map(a => a.label)]} rows={shown.map(m => [monthName(m.month), m.sessions, ...m.shares.map(pct)])} />
    </div>
  )
}

