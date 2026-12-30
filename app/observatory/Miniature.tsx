import type { ReactNode } from 'react'
import type { ArchetypesResult, ForecastResult, ObsessionResult, Results, UniverseResult } from '@/analytics/site/observatory/schemas'
import { ARCHETYPE, CATEGORICAL, INK, ROLE, RULE, THEME } from '@/app/research/theme'
import { EmptyFrame } from './EmptyStudy'
import { day, dayIndex, num } from './parts'
import type { Study } from './studies'
import s from './observatory.module.css'

/** Small drawings of the published results for the overview. Without a result: empty axes, and the note says so. */
export function Miniature({ study: { feature }, results: r, today }: { study: Study; results: Results; today: string }) {
  const drawn = feature === 'obsession_analysis' ? r.obsession_analysis && obsession(r.obsession_analysis.result)
    : feature === 'musical_universe' ? r.musical_universe && universe(r.musical_universe.result)
      : feature === 'wrapped_forecast' ? r.wrapped_forecast && forecast(r.wrapped_forecast.result)
        : r.listening_states && states(r.listening_states.result)
  const { figure, note } = drawn || { figure: <EmptyFrame feature={feature} today={today} />, note: 'Illustration only: this study has no results yet.' }
  return <><div className={s.mini}>{figure}</div><p className={s.miniNote}>{note}</p></>
}

interface Drawing { figure: ReactNode; note: string }
const W = 520, H = 220
const Frame = ({ children }: { children: ReactNode }) => <svg viewBox={`0 0 ${W} ${H}`} aria-hidden>{children}</svg>
const Baseline = () => <line x1={0} x2={W} y1={H - 1} y2={H - 1} stroke={INK} strokeWidth={THEME.line.axis} />
const points = (all: Array<[number, number]>) => all.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** The biggest song obsession, as its page opens. */
function obsession({ episodes }: ObsessionResult): Drawing | null {
  const songs = episodes.filter(x => x.entity_type === 'track')
  const e = [...(songs.length ? songs : episodes)].sort((a, b) => b.total_plays - a.total_plays)[0]
  if (!e) return null
  const step = W / e.weekly.length, y = (v: number) => H - 1 - Math.min(v, e.peak_plays) / e.peak_plays * (H - 11)
  const fitted = e.weekly.flatMap((w, i): Array<[number, number]> => (w.fitted == null ? [] : [[step * (i + 0.5), y(w.fitted)]]))
  return {
    figure: <Frame>
      {e.weekly.map((w, i) => <rect key={w.week} x={i * step + step * 0.1} y={y(w.plays)} width={Math.min(18, step * 0.8)} height={H - 1 - y(w.plays)} fill={ROLE.observed} />)}
      <polyline points={points(fitted)} fill="none" stroke={THEME.background} strokeWidth={5} />
      <polyline points={points(fitted)} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
      <Baseline />
    </Frame>,
    note: `Weekly plays of “${e.name}” by ${e.artist_name}. Dashed: the fitted decline.`,
  }
}

function universe({ networks }: UniverseResult): Drawing | null {
  const net = networks[0]
  if (!net) return null
  const at = new Map(net.nodes.map(n => [n.artist_id, `${(n.x * W).toFixed(1)} ${(n.y * H).toFixed(1)}`]))
  const color = (id: string | null) => CATEGORICAL[net.communities.findIndex(c => c.community_id === id)]
  // Artists in one of the coloured groups last, so that grey never covers them
  const nodes = [...net.nodes].sort((a, b) => Number(!!color(a.community_id)) - Number(!!color(b.community_id)))
  return {
    figure: <Frame>
      <path d={net.edges.filter(e => at.has(e.source) && at.has(e.target)).map(e => `M${at.get(e.source)}L${at.get(e.target)}`).join('')} stroke={RULE} strokeWidth={0.7} fill="none" />
      {nodes.map(n => <circle key={n.artist_id} cx={n.x * W} cy={n.y * H} r={color(n.community_id) ? 3.6 : 2.4} fill={color(n.community_id) ?? THEME.faint} />)}
    </Frame>,
    note: `${num(net.nodes.length)} artists and the ${num(net.edges.length)} links between them. Colour: the four largest groups.`,
  }
}

function forecast(f: ForecastResult): Drawing | null {
  const first = dayIndex(`${f.year}-01-01`), days = dayIndex(`${f.year}-12-31`) - first
  const top = Math.max(...f.trajectory.map(p => p.projected?.high90 ?? p.observed ?? 0), 1)
  const x = (d: string) => (dayIndex(d) - first) / days * W, y = (v: number) => H - 1 - v / top * (H - 11)
  const now: [number, number] = [x(f.as_of), y(f.observed_minutes)]
  const next = f.trajectory.flatMap(p => (p.projected ? [{ x: x(p.date), ...p.projected }] : []))
  const band = (hi: 'high50' | 'high90', lo: 'low50' | 'low90') => points([now, ...next.map((p): [number, number] => [p.x, y(p[hi])]), ...[...next].reverse().map((p): [number, number] => [p.x, y(p[lo])])])
  return {
    figure: <Frame>
      {[1, 2, 3].map(i => <line key={i} x1={0} x2={W} y1={H * i / 4} y2={H * i / 4} stroke={RULE} />)}
      <polygon points={band('high90', 'low90')} fill={ROLE.model} opacity={THEME.bandOpacity} />
      <polygon points={band('high50', 'low50')} fill={ROLE.model} opacity={THEME.bandOpacity} />
      <polyline points={points([now, ...next.map((p): [number, number] => [p.x, y(p.estimate)])])} fill="none" stroke={ROLE.model} strokeWidth={THEME.line.data} strokeDasharray="5 4" />
      <polyline points={points(f.trajectory.flatMap((p): Array<[number, number]> => (p.observed == null ? [] : [[x(p.date), y(p.observed)]])))} fill="none" stroke={ROLE.observed} strokeWidth={THEME.line.data} />
      <Baseline />
    </Frame>,
    note: `Minutes through ${f.year}: ${f.observed_minutes > 0 ? `heard by ${day(f.as_of, { day: 'numeric', month: 'long' })}, then ` : ''}projected with its 50% and 90% range.`,
  }
}

function states({ archetypes, months }: ArchetypesResult): Drawing | null {
  if (!months.length) return null
  const step = W / months.length
  return {
    figure: <Frame>
      {months.map((m, i) => m.shares.map((v, j) => {
        const under = m.shares.slice(0, j).reduce((a, b) => a + b, 0)
        return <rect key={`${m.month}${j}`} x={i * step} y={(H - 1) * (1 - under - v)} width={Math.max(1, step - 2)} height={Math.max(0, (H - 1) * v - 1)} fill={ARCHETYPE[archetypes[j].archetype_id]} />
      }))}
      <Baseline />
    </Frame>,
    note: `The average session, month by month. From the bottom: ${archetypes.map(x => x.label).join(', ')}.`,
  }
}
