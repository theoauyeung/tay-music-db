/**
 * Artists left out of the Lifetime page by choice. Together they stay out for as long as any
 * of them is among an edition's top 100 artists, and return with the first edition where none is.
 *
 * Applied when an edition is read, never when it is stored: the file keeps the true ranking.
 * The next in line takes each place. Totals, percentages and genres still count everyone.
 */
import { displayTitle } from '@/app/components/titles'
import { normName } from '../attribution'
import type { LifetimeArchive, LifetimeArtist, LifetimeEdition, LifetimeSong } from './types'

export const HIDDEN = ['Taylor Swift', 'Morgan Wallen', 'Zach Bryan']
const NAMES = HIDDEN.map(normName)
const TOP = 100

/** Take rows out and close the gaps, in the ranks now and in those of the edition before. */
function without<T extends LifetimeArtist | LifetimeSong>(rows: T[], out: (r: T) => boolean): T[] {
  const gone = rows.filter(out).flatMap(r => (r.was == null ? [] : [r.was]))
  return rows.filter(r => !out(r)).map((r, i) => ({ ...r, rank: i + 1, ...(r.was != null && { was: r.was - gone.filter(w => w < r.was!).length }) }))
}

export function visible(archive: LifetimeArchive): LifetimeArchive {
  const theirs = archive.artists.filter(a => NAMES.includes(normName(a.name)))
  if (!theirs.some(a => a.rank <= TOP)) return archive
  const keys = new Set(theirs.map(a => a.key))
  const named = (text: string) => NAMES.some(n => normName(text).includes(n))
  return {
    ...archive,
    artists: without(archive.artists, a => keys.has(a.key)),
    // A song by someone else stays, without the guest's name in its title
    songs: without(archive.songs, x => keys.has(x.key.slice(0, x.key.lastIndexOf('|')))).map(x => (named(x.title) ? { ...x, title: displayTitle(x.title) } : x)),
  }
}

/** The page's part of an edition, filled up again from the archive. `hidden`: someone was left out. */
export function visibleEdition(edition: LifetimeEdition, archive: LifetimeArchive): LifetimeEdition & { hidden: boolean } {
  const seen = visible(archive)
  return { ...edition, artists: seen.artists.slice(0, edition.artists.length), songs: seen.songs.slice(0, edition.songs.length), hidden: seen !== archive }
}
