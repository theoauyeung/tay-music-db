/**
 * Ranking helpers.
 *
 * Artists rank by weighted streams (or weighted minutes): each play is divided
 * between its artists by role, see attribution.ts. Actual appearances are
 * counted separately and are the only figures shown as "plays". Tracks and
 * albums rank by plain plays and minutes.
 */

import type { CreditRow } from './attribution'

export type { CreditRow } from './attribution'
export type RankMetric = 'minutes' | 'plays'

export interface ArtistAggregate {
  key: string
  mbid: string | null
  name: string
  /** Plays the artist appears on as primary or featured: whole numbers, unweighted. */
  listens: number
  primaryListens: number
  featuredListens: number
  /** Weighted streams: the ranking score, not a play count. */
  score: number
  /** Weighted milliseconds. */
  ms: number
  /** Full milliseconds of every play the artist appears on. */
  appearanceMs: number
  /** Milliseconds by share; across all artists these add up to the total. */
  shareMs: number
}

/** Contributors (no listening credit) are left out. */
export function aggregateArtists(credits: CreditRow[], msByListen: Map<string, number>): ArtistAggregate[] {
  const out = new Map<string, ArtistAggregate>()
  for (const c of credits) {
    if (c.role === 'contributor') continue
    const ms = msByListen.get(c.listen_id) ?? 0
    const a = out.get(c.artist_key) ?? {
      key: c.artist_key, mbid: c.artist_mbid, name: c.artist_name,
      listens: 0, primaryListens: 0, featuredListens: 0, score: 0, ms: 0, appearanceMs: 0, shareMs: 0,
    }
    a.listens++
    if (c.role === 'primary') a.primaryListens++
    else a.featuredListens++
    a.score += c.credit
    a.ms += ms * c.credit
    a.appearanceMs += ms
    a.shareMs += ms * c.share
    out.set(c.artist_key, a)
  }
  return [...out.values()]
}

type Scored = Pick<ArtistAggregate, 'name' | 'score' | 'ms'>

/** Sort order of artists, best first. Scores are compared to 1e-6 so float noise cannot break ties. */
export function compareArtists(metric: RankMetric): (a: Scored, b: Scored) => number {
  const q = (x: number) => Math.round(x * 1e6)
  const byScore = (a: Scored, b: Scored) => q(b.score) - q(a.score)
  const byMs = (a: Scored, b: Scored) => Math.round(b.ms) - Math.round(a.ms)
  const [first, second] = metric === 'minutes' ? [byMs, byScore] : [byScore, byMs]
  return (a, b) => first(a, b) || second(a, b) || a.name.localeCompare(b.name)
}

/** Weighted ranking. */
export function rankArtists(rows: ArtistAggregate[], metric: RankMetric, topN: number): ArtistAggregate[] {
  return [...rows].sort(compareArtists(metric)).slice(0, topN)
}

/** Who was listened to, who was only met as a guest, and who is only named in the credits. */
export function countArtistRoles(credits: CreditRow[]): { primary: number; featuredOnly: number; contributorOnly: number } {
  const best = new Map<string, number>()
  const order = { primary: 0, featured: 1, contributor: 2 }
  for (const c of credits) best.set(c.artist_key, Math.min(best.get(c.artist_key) ?? 2, order[c.role]))
  const n = (r: number) => [...best.values()].filter(x => x === r).length
  return { primary: n(0), featuredOnly: n(1), contributorOnly: n(2) }
}

export function rankEntities<T extends { listens: number; ms: number; name: string }>(
  rows: T[], metric: RankMetric, topN: number,
): T[] {
  const primary = (r: T) => (metric === 'minutes' ? r.ms : r.listens)
  const secondary = (r: T) => (metric === 'minutes' ? r.listens : r.ms)
  return [...rows]
    .sort((a, b) => primary(b) - primary(a) || secondary(b) - secondary(a) || a.name.localeCompare(b.name))
    .slice(0, topN)
}

export const toMinutes = (ms: number) => Math.round(ms / 60_000)
