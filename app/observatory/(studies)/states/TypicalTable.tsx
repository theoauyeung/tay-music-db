import type { ArchetypesResult } from '@/analytics/site/observatory/schemas'
import { num } from '@/app/observatory/parts'
import { colorOf } from './pieces'
import { FEATURE_TEXT } from './words'
import s from './states.module.css'

/** What really happens in sessions that are mostly one archetype. In bold: what sets it furthest apart. */
export function TypicalTable({ result: { archetypes, definition, typical } }: { result: ArchetypesResult }) {
  const marks = archetypes.map(a => new Set([...a.profile].sort((x, y) => Math.abs(y.z) - Math.abs(x.z)).slice(0, 2).map(p => p.feature)))
  return (
    <>
      <div className={s.wide} tabIndex={0} role="group" aria-label="What each archetype looks like">
        <table className={s.typical}>
          <thead>
            <tr>
              <th scope="col"><span className={s.small}>In a typical session</span></th>
              <th scope="col">Average<small>all sessions</small></th>
              {archetypes.map((a, j) => <th key={a.archetype_id} scope="col"><i style={{ background: colorOf(a) }} />{a.label}<small>{num(typical.archetypes[j].sessions)} sessions</small></th>)}
            </tr>
          </thead>
          <tbody>
            {definition.features.map((f, i) => {
              const { asks, show } = FEATURE_TEXT[f] ?? { asks: f, show: String }
              return (
                <tr key={f}>
                  <th scope="row">{asks}</th>
                  <td>{show(typical.average[i])}</td>
                  {archetypes.map((a, j) => { const v = typical.archetypes[j].values; return <td key={a.archetype_id} data-marks={marks[j].has(f)}>{v ? show(v[i]) : '–'}</td> })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className={s.small}>Bold: the two measurements that set the archetype furthest apart. Sessions without a majority count only in the average.</p>
    </>
  )
}
