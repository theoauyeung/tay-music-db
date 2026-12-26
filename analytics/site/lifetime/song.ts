import { normName } from '../attribution'
import { songTitle } from '../song-title'

/** Notes that name another release of the same recording, not another recording. */
const SAME = [
  /\bremaster(?:ed)?\b/i,
  /^(?:mono|stereo|radio|single|album|original|extended|main|full length)(?:\s+(?:version|edit|mix|cut))?$/i,
  /^bonus track$/i, /^deluxe(?: edition)?$/i, /^prod(?:\.|uced)\s/i, /^(?:feat\.?|ft\.?|featuring|with)\s/i,
  /^(?:music )?from\b.*(?:["“”]|motion picture|soundtrack|\bfilm\b|\balbum\b|\bmovie\b)/i,
]
const same = (note: string) => SAME.some(re => re.test(note.trim()))

/**
 * What a song is ranked under. Remasters, radio edits, bonus tracks and different spellings
 * of one recording are joined; live takes, remixes, re-recordings and demos stay songs of their own.
 */
export function recordingTitle(title: string): string {
  const [name, ...notes] = title.split(/\s+[-–—]\s+/)
  const bare = [name, ...notes.filter(n => !same(n.replace(/\s*[([].*$/, '') || n))]
    .join(' ').replace(/\s*[([]([^()[\]]*)[)\]]/g, (all, note: string, at: number) => (at > 0 && same(note) ? '' : all))
  return songTitle(bare) || normName(title)
}
