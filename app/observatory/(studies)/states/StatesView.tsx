'use client'

import { useState } from 'react'
import { Artwork } from '@/app/components/Artwork'
import type { StatesResult } from '@/analytics/site/observatory/schemas'
import { DataTable, day, Figure, INK, MUTED, pct, RULE } from '@/app/observatory/parts'
import s from '@/app/observatory/observatory.module.css'

const W = 1120, LEFT = 150, LANE = 40

export function StatesView({ result: r }: { result: StatesResult }) {
  const [hover, setHover] = useState<number | null>(null)
  const name = (id: string) => {
    const i = r.states.findIndex(x => x.state_id === id)
    return r.states[i]?.label ?? `State ${String.fromCharCode(65 + Math.max(0, i))}`
  }
  const now = r.states.find(x => x.state_id === r.current.state_id)
  if (!now || !r.timeline.length) return <p className={s.empty}>No states have been found.</p>
  const step = (W - LEFT) / r.timeline.length
  const H = r.states.length * LANE + 30
  const w = hover == null ? null : r.timeline[hover]
  const most = Math.max(...r.states.flatMap(x => x.profile.map(p => Math.abs(p.z))), 1)
  // One label every three months
  const months = r.timeline.map((t, i) => ({ i, m: t.week.slice(0, 7) })).filter((t, k, all) => (k === 0 || all[k - 1].m !== t.m) && (Number(t.m.slice(5)) - 1) % 3 === 0)
  return (
    <>
      <div className={s.current}>
        <p className={s.label}>MOST RECENTLY</p>
        <p className={s.currentName}>{name(now.state_id)}</p>
        <p>{now.description} {pct(r.current.probability)} likely in the last full week, and in this state since {day(r.current.since, { day: 'numeric', month: 'long' })}.</p>
      </div>
      <Figure caption="WEEK BY WEEK" minWidth={720}
        note={w ? <>Week of {day(w.week)}: <strong>{name(w.state_id)}</strong>, {pct(w.probability)} likely</> : 'Paler weeks are less certain'}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Most likely state for each of ${r.timeline.length} weeks.`} onPointerLeave={() => setHover(null)}>
          {r.states.map((st, i) => (
            <g key={st.state_id}>
              <text x={0} y={i * LANE + 25} fontSize={13} fill={INK} fontWeight={st.state_id === now.state_id ? 600 : 400}>{name(st.state_id)}</text>
              <line x1={LEFT} x2={W} y1={i * LANE + 20.5} y2={i * LANE + 20.5} stroke={RULE} />
            </g>
          ))}
          {r.timeline.map((t, i) => (
            <rect key={t.week} x={LEFT + i * step + 0.75} y={r.states.findIndex(x => x.state_id === t.state_id) * LANE + 8} width={Math.max(1, step - 1.5)} height={25}
              fill={t.probability >= 0.75 ? INK : '#A3A096'} />
          ))}
          {hover != null && <line x1={LEFT + (hover + 0.5) * step} x2={LEFT + (hover + 0.5) * step} y1={0} y2={r.states.length * LANE} stroke={MUTED} />}
          {months.map(({ i, m }) => <text key={m} x={LEFT + i * step} y={H - 6} fontSize={12} fill={MUTED}>{day(`${m}-01`, { month: 'short', year: 'numeric' })}</text>)}
          {r.timeline.map((t, i) => <rect key={t.week} x={LEFT + i * step} y={0} width={step} height={H - 20} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />)}
        </svg>
      </Figure>

      <ul className={s.states}>
        {r.states.map(st => (
          <li key={st.state_id}>
            <h3>{name(st.state_id)}</h3>
            {st.description && <p>{st.description}</p>}
            <p className={s.range}>{pct(st.share_of_weeks)} of weeks · lasts {st.average_weeks} weeks on average</p>
            <dl className={s.profile} aria-label="Compared with an average week">
              {st.profile.map(p => (
                <div key={p.feature}>
                  <dt>{p.feature}</dt>
                  <dd title={`${p.z > 0 ? '+' : ''}${p.z} standard deviations`}>
                    <span className={s.sr}>{p.z > 0.25 ? 'above' : p.z < -0.25 ? 'below' : 'about'} average</span>
                    <i style={p.z >= 0 ? { left: '50%', width: `${(p.z / most) * 50}%` } : { right: '50%', width: `${(-p.z / most) * 50}%` }} />
                  </dd>
                </div>
              ))}
            </dl>
            <p className={s.profileKey}><span>below average</span><span>above</span></p>
            <div className={s.records}>{st.albums.map(a => <div key={a.name}><Artwork src={a.image_url} alt={a.name} kind="album" size={56} /><span>{a.name}<small>{a.artist_name}</small></span></div>)}</div>
            <p className={s.range}>{st.artists.map(a => a.name).join(', ')}</p>
          </li>
        ))}
      </ul>

      <div className={s.subhead}><h3>What tends to follow</h3><p className={s.meaning}>Read across: the chance of each state in the week after. Most weeks simply continue.</p></div>
      <div className={s.scroll}>
        <table className={s.matrix}>
          <thead><tr><th scope="col">This week</th>{r.states.map(x => <th key={x.state_id} scope="col">{name(x.state_id)}</th>)}</tr></thead>
          <tbody>
            {r.states.map((x, i) => (
              <tr key={x.state_id}><th scope="row">{name(x.state_id)}</th>
                {r.transitions[i].map((p, j) => <td key={j} style={{ background: `rgba(41, 41, 35, ${(p * 0.95).toFixed(3)})`, color: p > 0.5 ? '#F7F5EF' : INK }}>{p ? pct(p) : '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <DataTable title="Every week and its state" head={['Week of', 'State', 'Probability']} rows={r.timeline.map(t => [day(t.week), name(t.state_id), pct(t.probability)])} />
    </>
  )
}
