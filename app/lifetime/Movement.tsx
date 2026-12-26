import s from './lifetime.module.css'

/** How far an entry moved since the edition before. Nothing in the first edition. */
export function Movement({ rank, was }: { rank: number; was?: number | null }) {
  if (was === undefined) return null
  if (was === null) return <span className={s.move} title="Not in the edition before">NEW</span>
  const by = was - rank
  if (!by) return <span className={s.move} role="img" aria-label="No change" title="No change">–</span>
  const words = `${by > 0 ? 'Up' : 'Down'} ${Math.abs(by)}, from number ${was}`
  return <span className={s.move} role="img" aria-label={words} title={words}>{by > 0 ? '↑' : '↓'} {Math.abs(by)}</span>
}
