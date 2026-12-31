/**
 * The collection in numbers: a description of the hand-picked list and nothing else. Every song
 * counts once, whatever its rank and however often it was played. Ranks only order artists that are tied.
 */
import { normName } from '@/analytics/site/attribution'
import { albumTitle } from '@/analytics/site/eras/build'
import type { Entry } from './collection'

/** Those with equal counts share a rank. */
export interface Ranked { name: string; songs: number; rank: number }
export interface Numbers {
  songs: number
  artists: number
  albums: number
  /** Null while no release year is known. */
  span: { from: number; to: number } | null
  /** Every decade from the first to the last, those without a song included. */
  decades: Array<{ decade: number; songs: number }>
  /** All that share the highest count. */
  topDecades: number[]
  topArtists: string[]
  /** Every artist: most songs first, and of those with equally many the one whose best song stands higher. */
  ranking: Ranked[]
  /** Songs whose first release is not known. They are left out of the span and the decades. */
  undated: number
}

const GUESTS = /\s*[([]?\s*\b(?:feat\.?|ft\.?|featuring)\s.*$/i

/**
 * Who a song is counted for: its main artist, not the guests, so each song counts once.
 * "Drake, Rihanna" counts for Drake if he is also in the list alone. Otherwise the credit stays
 * whole, as nothing tells two artists from one called "Earth, Wind & Fire".
 */
export function mainArtists(credits: string[]): string[] {
  const names = credits.map(c => c.replace(GUESTS, '').trim() || c)
  const known = [...new Set(names)].sort((a, b) => a.length - b.length)
  return names.map(n => known.find(k => normName(k) === normName(n)
    || (n.toLowerCase().startsWith(k.toLowerCase()) && /^\s*(?:,|&|\+|\/|;|\band\b|\bwith\b|\bx\b)\s*\S/i.test(n.slice(k.length)))) ?? n)
}

/** `years`: the year each entry's recording first came out, by its key. A year set by hand goes first. */
export function numbers(entries: Entry[], years: Record<string, number | null>): Numbers {
  const count = <K>(all: K[]) => { const m = new Map<K, number>(); for (const k of all) m.set(k, (m.get(k) ?? 0) + 1); return m }
  const most = <K>(m: Map<K, number>) => { const top = Math.max(0, ...m.values()); return [...m].filter(([, n]) => n === top).map(([k]) => k) }

  const artists = mainArtists(entries.map(e => e.artist))
  const perArtist = count(artists)
  const best = (name: string) => Math.min(...entries.filter((_, i) => artists[i] === name).map(e => e.rank))
  const sorted = [...perArtist].map(([name, songs]) => ({ name, songs, best: best(name) })).sort((a, b) => b.songs - a.songs || a.best - b.best)
  const ranking = sorted.map(({ name, songs }) => ({ name, songs, rank: sorted.findIndex(b => b.songs === songs) + 1 }))
  const topArtists = ranking.filter(a => a.rank === 1).map(a => a.name)

  const known = entries.map(e => e.year ?? years[e.key] ?? null).filter((y): y is number => y !== null)
  const span = known.length ? { from: Math.min(...known), to: Math.max(...known) } : null
  const decadeOf = (y: number) => Math.floor(y / 10) * 10, perDecade = count(known.map(decadeOf))
  const decades = []
  if (span) for (let d = decadeOf(span.from); d <= span.to; d += 10) decades.push({ decade: d, songs: perDecade.get(d) ?? 0 })

  return {
    songs: entries.length, artists: perArtist.size,
    // One album in its remastered and its plain edition is one album; two artists' "Greatest Hits" are two
    albums: new Set(entries.map((e, i) => `${normName(artists[i])}|${normName(albumTitle(e.album))}`)).size,
    span, decades, topDecades: most(perDecade).sort((a, b) => a - b), topArtists, ranking,
    undated: entries.length - known.length,
  }
}
