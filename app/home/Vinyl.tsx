import type { CollectionRecord } from './collection'
import s from './home.module.css'

// Radii out of 100. Wider gaps between songs, as on a pressed record.
const GAPS = [54, 65, 77, 87]
const GROOVES = Array.from({ length: 44 }, (_, i) => 41 + i * 1.28)
  .filter(r => GAPS.every(g => Math.abs(g - r) > 0.9))

/** A twelve-inch record. The disc turns; the light on it stays where it is. */
export function Vinyl({ record }: { record: CollectionRecord }) {
  const small = (text: string) => Math.min(5, 78 / text.length)
  return (
    <div className={s.vinyl} aria-hidden>
      <svg className={s.disc} viewBox="-100 -100 200 200">
        <circle r="100" fill="#171715" />
        <circle r="98" fill="none" stroke="#34342F" strokeWidth=".6" />
        <g fill="none" stroke="#2C2C28" strokeWidth=".45">
          {GROOVES.map((r, i) => <circle key={r} r={r} opacity={i % 3 === 0 ? 1 : 0.6} />)}
        </g>
        <g fill="none" stroke="#0E0E0D" strokeWidth="1.3">
          {GAPS.map(r => <circle key={r} r={r} />)}
        </g>
        <circle r="34" fill={record.label} />
        <circle r="31.6" fill="none" stroke={record.labelInk} strokeWidth=".35" opacity=".55" />
        <g fill={record.labelInk} textAnchor="middle" style={{ fontFamily: 'var(--serif)' }}>
          <text y="-15" fontSize={small(record.artist)}>{record.artist}</text>
          <text y="17" fontSize={small(record.title)} fontStyle="italic">{record.title}</text>
          <text y="24" fontSize="3.2" letterSpacing=".3">{record.year} · Side A</text>
        </g>
        <circle r="2.6" fill="#F7F5EF" />
        <circle r="2.6" fill="none" stroke="#000" strokeOpacity=".35" strokeWidth=".5" />
      </svg>
      <div className={s.light} />
    </div>
  )
}
