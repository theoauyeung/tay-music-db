import { quarterOf } from '@/analytics/site/eras/quarters'
import type { Chapter, EraArtist } from '@/analytics/site/eras/types'
import type { Metric } from '@/app/components/editorial'

export const mins = (ms: number) => Math.round(ms / 60_000)
export const quarterName = (c: { id: string; year: number }) => `${quarterOf(c.id)!.name} ${c.year}`
export const pct = (x: number) => (x > 0 && x < 0.005 ? '<1%' : `${Math.round(x * 100)}%`)
export const points = (p: number) => { const r = Math.round(p); return r === 0 ? '0' : `${r > 0 ? '+' : '−'}${Math.abs(r)}` }

export function ordered<T extends { ms: number; plays: number }>(rows: T[], metric: Metric): T[] {
  const [a, b] = metric === 'minutes' ? (['ms', 'plays'] as const) : (['plays', 'ms'] as const)
  return [...rows].sort((x, y) => y[a] - x[a] || y[b] - x[b])
}
export const leader = (c: Chapter): EraArtist | undefined => ordered(c.artists, 'minutes')[0]

/** Up to five artists, each from the chapter they defined most, in order of time. No one appears twice. */
export function montage(chapters: Chapter[]) {
  const best = new Map<string, { chapter: Chapter; artist: EraArtist }>()
  for (const chapter of chapters) for (const artist of ordered(chapter.artists, 'minutes').slice(0, 3)) {
    const had = best.get(artist.key)
    if (artist.photo && (!had || artist.share > had.artist.share)) best.set(artist.key, { chapter, artist })
  }
  const picked: Array<{ chapter: Chapter; artist: EraArtist }> = []
  for (const x of [...best.values()].sort((a, b) => b.artist.share - a.artist.share)) {
    if (picked.length < 5 && !picked.some(p => p.chapter.id === x.chapter.id)) picked.push(x)
  }
  return picked.sort((a, b) => a.chapter.number - b.chapter.number)
}
