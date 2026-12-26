import { fmtDay, num } from '@/app/components/editorial'

/** Attributed plays can be fractions; below ten the fraction is worth showing. */
export const credited = (n: number) => (n >= 9.95 ? num(Math.round(n)) : n < 0.05 ? '<0.1' : n.toFixed(1).replace(/\.0$/, ''))
export const percent = (share: number) => {
  const p = share * 100
  return p >= 0.995 ? `${p.toFixed(1)}%` : p >= 0.005 ? `${p.toFixed(2)}%` : '<0.01%'
}
export const longDay = (d: string) => fmtDay(d, { day: 'numeric', month: 'long', year: 'numeric' })
