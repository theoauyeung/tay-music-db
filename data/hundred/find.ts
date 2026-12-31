import { normName } from '@/analytics/site/attribution'

const words = (s: string) => s.replace(/['’]/g, '').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).map(normName)

/** Whether every word of the search begins a word of the title or the artist. "mkgee" finds Mk.gee, and "art" does not find Heart. */
export function found(search: string, song: { title: string; artist: string }): boolean {
  const asked = words(search)
  if (!asked.length) return !search.trim()
  const there = words(`${song.title} ${song.artist}`), whole = normName(search)
  return asked.every(a => there.some(w => w.startsWith(a))) || [song.title, song.artist].some(x => normName(x).startsWith(whole))
}
