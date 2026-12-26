import { normName } from '../attribution'
import type { LifetimeArchive, LifetimeArtist, LifetimeSong } from './types'

export const MOST_FOUND = 50
export type Kind = 'artists' | 'songs'

/** Every word must occur in the name, or in a song's title or artist. Best ranked first. */
export function searchArchive(archive: LifetimeArchive, kind: Kind, query: string): { total: number; rows: Array<LifetimeArtist | LifetimeSong> } {
  const words = query.split(/\s+/).map(w => normName(w)).filter(Boolean)
  if (!words.length) return { total: 0, rows: [] }
  const text = (r: LifetimeArtist | LifetimeSong) => ('title' in r ? `${normName(r.title)} ${normName(r.artist)}` : normName(r.name))
  const found = (archive[kind] as Array<LifetimeArtist | LifetimeSong>).filter(r => { const t = text(r); return words.every(w => t.includes(w)) })
  return { total: found.length, rows: found.slice(0, MOST_FOUND) }
}
