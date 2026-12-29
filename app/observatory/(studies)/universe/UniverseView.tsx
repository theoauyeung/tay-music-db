'use client'

import { useMemo, useState } from 'react'
import { Artwork } from '@/app/components/Artwork'
import type { NetworkKind, UniverseResult } from '@/analytics/site/observatory/schemas'
import { Choice, COMMUNITY_COLORS, DataTable, day, Figure, FAINT, INK, IVORY, MUTED, num, pct } from '@/app/observatory/parts'
import s from '@/app/observatory/observatory.module.css'

const W = 1000, H = 620
const KINDS: ReadonlyArray<readonly [NetworkKind, string]> = [['session', 'Played together'], ['collaboration', 'Recorded together'], ['similarity', 'Sound alike']]
const MEANING: Record<NetworkKind, string> = {
  session: 'A line joins artists heard close together more often than chance explains.',
  collaboration: 'A line joins artists credited on the same recording.',
  similarity: 'A line joins each artist to the most alike by genre.',
}

export function UniverseView({ result }: { result: UniverseResult }) {
  const [kind, setKind] = useState<NetworkKind>(result.networks[0]?.kind ?? 'session')
  const [picked, setPicked] = useState(result.artists[0]?.artist_id)
  const [hover, setHover] = useState<string | null>(null)
  const net = result.networks.find(n => n.kind === kind) ?? result.networks[0]
  const artists = useMemo(() => new Map(result.artists.map(a => [a.artist_id, a])), [result])
  const links = useMemo(() => {
    const m = new Map<string, Array<[string, number]>>()
    for (const e of net?.edges ?? []) for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) m.set(a, [...(m.get(a) ?? []), [b, e.weight]])
    for (const v of m.values()) v.sort((a, b) => b[1] - a[1])
    return m
  }, [net])
  if (!net || !picked) return <p className={s.empty}>No network has been drawn.</p>

  // An artist picked in one network may be missing from another
  const here = net.nodes.some(n => n.artist_id === picked) ? picked : result.artists.find(x => net.nodes.some(n => n.artist_id === x.artist_id))!.artist_id
  const focus = hover ?? here
  const near = new Set([focus, ...(links.get(focus) ?? []).map(l => l[0])])
  const nodes = new Map(net.nodes.map(n => [n.artist_id, n]))
  const most = Math.max(...result.artists.map(a => a.minutes), 1)
  const radius = (id: string) => 7 + 28 * Math.sqrt((artists.get(id)?.minutes ?? 0) / most)
  const color = (community: string | null) => COMMUNITY_COLORS[net.communities.findIndex(c => c.community_id === community)] ?? FAINT
  const name = (id: string) => artists.get(id)?.name ?? id
  const a = artists.get(focus)
  /** Until a group is named by hand it goes by the artist at its centre. */
  const title = (c: (typeof net.communities)[number]) => c.label ?? `Around ${name(c.defining_artists[0])}`
  const home = net.communities.find(c => c.community_id === nodes.get(focus)?.community_id)
  const group = (id: string) => { const c = net.communities.find(x => x.community_id === nodes.get(id)?.community_id); return c ? title(c) : '—' }
  const large = new Set(result.artists.filter(x => nodes.has(x.artist_id)).sort((x, y) => y.minutes - x.minutes).slice(0, 12).map(x => x.artist_id))

  // Names of the picked artist and its links always show; other large ones only where there is room
  const names = net.nodes.filter(n => near.has(n.artist_id) || large.has(n.artist_id))
    .sort((x, y) => Number(y.artist_id === focus) - Number(x.artist_id === focus) || Number(near.has(y.artist_id)) - Number(near.has(x.artist_id)) || radius(y.artist_id) - radius(x.artist_id))
  const labels: Array<{ id: string; x: number; y: number; half: number }> = []
  for (const n of names) {
    const box = { id: n.artist_id, x: n.x * W, y: n.y * H + radius(n.artist_id) + 14, half: name(n.artist_id).length * 3.2 }
    if (near.has(n.artist_id) || labels.every(l => Math.abs(l.y - box.y) > 14 || Math.abs(l.x - box.x) > l.half + box.half + 4)) labels.push(box)
  }

  return (
    <>
      <div className={s.subhead} style={{ marginTop: 0 }}>
        <p className={s.meaning}>{MEANING[kind]} Larger circles were played for longer.</p>
        <Choice label="Network" value={kind} onChange={setKind} options={KINDS.filter(([k]) => result.networks.some(n => n.kind === k))} />
      </div>
      <div className={s.universe}>
        <Figure caption="POINT AT AN ARTIST, OR SELECT ONE TO KEEP IT" minWidth={760}>
          <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Network of artists">
            {net.edges.map(e => {
              const p = nodes.get(e.source), q = nodes.get(e.target)
              if (!p || !q) return null
              const lit = e.source === focus || e.target === focus
              const [x1, y1, x2, y2] = [p.x * W, p.y * H, q.x * W, q.y * H]
              // Bowed slightly, so crossing lines stay apart
              return <path key={`${kind}-${e.source}-${e.target}`} className={s.edge} d={`M${x1} ${y1} Q${(x1 + x2) / 2 + (y2 - y1) * 0.12} ${(y1 + y2) / 2 - (x2 - x1) * 0.12} ${x2} ${y2}`}
                fill="none" stroke={lit ? INK : '#C4C0B5'} strokeOpacity={lit ? 0.85 : 0.6} strokeWidth={lit ? 0.8 + e.weight * 1.6 : 0.4 + e.weight * 0.8} />
            })}
            {[...net.nodes].sort((x, y) => radius(y.artist_id) - radius(x.artist_id)).map(n => {
              const id = n.artist_id, r = radius(id), on = near.has(id)
              return (
                <g key={id} className={s.node} role="button" tabIndex={0} aria-pressed={here === id} aria-label={name(id)}
                  style={{ transform: `translate(${n.x * W}px, ${n.y * H}px)` }}
                  onPointerEnter={() => setHover(id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(id)} onBlur={() => setHover(null)}
                  onClick={() => setPicked(id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(id) } }}>
                  <circle r={Math.max(r, 14)} fill="transparent" />
                  <circle r={r} fill={color(n.community_id)} fillOpacity={on ? 1 : 0.5} stroke={id === focus ? INK : IVORY} strokeWidth={2} />
                </g>
              )
            })}
            {/* Names last, so no circle covers one */}
            {labels.map(({ id, x, y }) => {
              const on = near.has(id)
              return <text key={id} className={s.nodeLabel} aria-hidden style={{ transform: `translate(${x}px, ${y}px)` }} textAnchor="middle" fontSize={12} fill={on ? INK : MUTED} stroke={IVORY} strokeWidth={3.5} paintOrder="stroke" fontWeight={id === focus ? 600 : 400}>{name(id)}</text>
            })}
          </svg>
        </Figure>
        {a && (
          <aside className={s.artistNote} aria-live="polite">
            <div className={s.portrait}><Artwork src={a.image_url} alt={a.name} kind="artist" sizes="240px" /></div>
            <h3 className={s.featureName} style={{ fontSize: 26 }}>{a.name}</h3>
            <p className={s.byline}>{home ? title(home) : 'In no group'}</p>
            <p>{num(a.minutes)} minutes · {num(a.plays)} plays<br />First heard {day(a.first_heard)}</p>
            <p className={s.label} style={{ marginTop: 14 }}>CLOSEST CONNECTIONS</p>
            <ul>{(links.get(focus) ?? []).slice(0, 4).map(([id]) => <li key={id}>{name(id)}</li>)}{!links.get(focus) && <li>None in this network</li>}</ul>
          </aside>
        )}
      </div>
      <ul className={s.communities}>
        {net.communities.map(c => (
          <li key={c.community_id}>
            <h3><i style={{ background: color(c.community_id) }} />{title(c)}</h3>
            <p>Built around {c.defining_artists.map(name).join(', ')}.</p>
            <p className={s.range}>{pct(c.share_of_minutes)} of listening time</p>
          </li>
        ))}
      </ul>
      <DataTable title="All artists in this network" head={['Artist', 'Group', 'Minutes', 'Plays', 'Connections']}
        rows={result.artists.filter(x => nodes.has(x.artist_id)).sort((x, y) => y.minutes - x.minutes).map(x => [x.name, group(x.artist_id), num(x.minutes), num(x.plays), links.get(x.artist_id)?.length ?? 0])} />
    </>
  )
}
