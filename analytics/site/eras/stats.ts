/** Share of a whole, by key. */
export type Shares = Map<string, number>

export function shares(ms: Map<string, number>): Shares {
  const total = [...ms.values()].reduce((a, b) => a + b, 0)
  return new Map(total > 0 ? [...ms].map(([k, v]) => [k, v / total]) : [])
}

/** Jensen-Shannon divergence in bits: 0 for the same mix, 1 for nothing in common. */
export function jsd(p: Shares, q: Shares): number {
  let d = 0
  for (const k of new Set([...p.keys(), ...q.keys()])) {
    const a = p.get(k) ?? 0, b = q.get(k) ?? 0, m = (a + b) / 2
    if (a > 0) d += a / 2 * Math.log2(a / m)
    if (b > 0) d += b / 2 * Math.log2(b / m)
  }
  return Math.min(1, Math.max(0, d))
}

/** The number of equally played artists that would be as varied (exponential of Shannon entropy). */
export const effectiveCount = (p: Shares) => Math.exp(-[...p.values()].reduce((s, x) => s + (x > 0 ? x * Math.log(x) : 0), 0))
export const topShare = (p: Shares, n: number) => [...p.values()].sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0)
