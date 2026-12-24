/**
 * Chapter titles and sentences, written from the figures only.
 *
 * A title needs a clear reason: a subgenre, family or artist well above its
 * usual place in the archive, and enough genre coverage to say so. Without one,
 * the chapter is named by its dates. No title is used twice.
 *
 * Some artists are never named (HIDE in build.ts), so no sentence may claim that
 * an artist was the most played.
 */
import { BROAD, familyName, UNCLASSIFIED, type FamilyId } from './taxonomy'
import { quarterOf } from './quarters'
import type { Chapter, Change, EraGenre } from './types'

/** What the text needs to know about a chapter, before it has a title. */
export type Untitled = Omit<Chapter, 'title' | 'titleBasis' | 'description' | 'genreNote' | 'change'>

const MIN_COVERAGE = 0.6
const MIN_MS = 20 * 3_600_000

const SUBS: Record<string, string> = {
  britpop: 'Britpop', 'jazz rap': 'Jazz Rap', 'indie rock': 'Indie Rock', 'indie pop': 'Indie Pop', 'indie folk': 'Indie Folk', shoegaze: 'Shoegaze', 'dream pop': 'Dream Pop',
  'post-rock': 'Post-Rock', 'post-punk': 'Post-Punk', house: 'House', 'tech house': 'Tech House', 'tropical house': 'Tropical House', 'progressive house': 'Progressive House', 'deep house': 'Deep House', 'electro house': 'Electro House',
  'future bass': 'Future Bass', 'uk garage': 'UK Garage', country: 'Country', 'country pop': 'Country Pop', 'contemporary country': 'Country', 'trap': 'Trap', 'psychedelic rock': 'Psychedelic Rock',
  'synth-pop': 'Synth-Pop', synthpop: 'Synth-Pop', 'art rock': 'Art Rock', 'alternative rock': 'Alternative Rock', 'pop rock': 'Pop Rock', 'neo soul': 'Neo Soul', 'conscious hip hop': 'Conscious Hip-Hop', 'uk hip hop': 'UK Hip-Hop', 'downtempo': 'Downtempo', edm: 'EDM',
}
const SHORT: Record<FamilyId, string> = { rock: 'Rock', indie: 'Indie', folk: 'Country and Folk', pop: 'Pop', soul: 'Soul', hiphop: 'Hip-Hop', jazz: 'Jazz', electronic: 'Electronic' }
const SEASON = ['Winter', 'Spring', 'Summer', 'Autumn']
const an = (w: string) => (/^[AEIOU](?!K)/.test(w) ? 'An' : 'A')
const pct = (x: number) => `${Math.round(x * 100)}%`

/** Shares among classified time, so a gap in the metadata does not read as a change of taste. */
export function classifiedShares(genres: EraGenre[]) {
  const known = 1 - (genres.find(g => g.id === UNCLASSIFIED)?.share ?? 0)
  const of = (x: number) => (known > 0 ? x / known : 0)
  return {
    known,
    families: new Map(genres.filter(g => g.id !== UNCLASSIFIED).map(g => [g.id as FamilyId, of(g.share)])),
    subs: new Map(genres.flatMap(g => g.subs.map(s => [s.name, of(s.share)] as const))),
  }
}

export function titles(chapters: Untitled[]): Array<{ title: string; basis: string | null }> {
  const mixes = chapters.map(c => classifiedShares(c.genres))
  const usable = chapters.map((c, i) => c.ms >= MIN_MS && mixes[i].known >= MIN_COVERAGE)
  const mean = (pick: (i: number) => number) => {
    const xs = chapters.map((_, i) => i).filter(i => usable[i]).map(pick)
    return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
  }
  interface Idea { at: number; theme: string; title: string; basis: string; strength: number }
  const ideas: Idea[] = []
  chapters.forEach((c, i) => {
    if (!usable[i]) return
    const [lead, second] = [...c.artists].sort((a, b) => b.ms - a.ms)
    if (lead && lead.share >= 0.1 && lead.share >= 1.6 * (second?.share ?? 0)) {
      ideas.push({ at: i, theme: lead.key, title: `The ${bare(lead.name)} Chapter`, strength: 1.2 * lead.share * Math.log2(lead.share / 0.02), basis: `${lead.name} alone took ${pct(lead.share)} of listening time` })
    }
    const consider = (name: string, share: number, usual: number, before: number[], min: number, times: number, weight: number, season: boolean) => {
      if (share < min || share < times * usual) return
      const last = before[before.length - 1]
      const revival = last != null && share >= 1.4 * last && Math.max(0, ...before.slice(0, -1)) >= 0.7 * share
      const title = revival ? `The ${name} Revival` : season ? `${an(name)} ${name} ${SEASON[c.quarter - 1]}` : `The ${name} Chapter`
      ideas.push({ at: i, theme: revival ? title : name, title, strength: weight * share * Math.log2(share / usual), basis: `${name} ${revival ? `rose from ${pct(last)} to` : 'made up'} ${pct(share)} of classified listening, against ${pct(usual)} in an average quarter` })
    }
    // Nothing but the two leading artists: weaker than any theme, better than a date
    if (lead && second && lead.share + second.share >= 0.1) {
      ideas.push({ at: i, theme: [lead.key, second.key].sort().join('|'), title: `${lead.name} and ${second.name}`, strength: 0, basis: `they were two of the most-played artists, with ${pct(lead.share + second.share)} of listening time between them` })
    }
    const past = chapters.map((_, j) => j).filter(j => j < i && usable[j])
    for (const [sub, share] of mixes[i].subs) {
      if (SUBS[sub]) consider(SUBS[sub], share, mean(j => mixes[j].subs.get(sub) ?? 0), past.map(j => mixes[j].subs.get(sub) ?? 0), 0.05, 1.5, 2, false)
    }
    for (const [family, share] of mixes[i].families) {
      consider(SHORT[family], share, mean(j => mixes[j].families.get(family) ?? 0), past.map(j => mixes[j].families.get(family) ?? 0), 0.15, 1.3, 1, true)
    }
  })
  const out = chapters.map((c): { title: string; basis: string | null } => ({ title: `${quarterOf(c.id)!.name} ${c.year}`, basis: null }))
  const used = new Set<string>()
  // The clearest cases choose first. A theme names one chapter, except as its revival.
  for (const idea of ideas.sort((a, b) => b.strength - a.strength)) {
    if (out[idea.at].basis || used.has(idea.theme)) continue
    used.add(idea.theme)
    out[idea.at] = { title: idea.title, basis: idea.basis }
  }
  return out
}

/** "The 1975" after another "The". */
const bare = (name: string) => name.replace(/^the\s+/i, '')
/** A sentence ending in a name that ends in a full stop needs no second one. */
const tidy = (s: string) => s.replace(/\.\.(?=\s|$)/g, '.')

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

export function describe(c: Untitled, previous: Untitled | null): string {
  if (c.status === 'empty') return 'No listening was recorded in these three months.'
  const { known, families, subs } = classifiedShares(c.genres)
  const out: string[] = []
  const ranked = [...families].sort((a, b) => b[1] - a[1])
  if (known >= MIN_COVERAGE && ranked.length > 1) {
    const top = [...subs].sort((a, b) => b[1] - a[1]).filter(([s]) => !BROAD.has(s)).slice(0, 2).map(([s]) => s)
    out.push(`${familyName(ranked[0][0])} led with ${pct(ranked[0][1])} of classified listening, ${pct(ranked[0][1]) === pct(ranked[1][1]) ? `level with ${familyName(ranked[1][0])}` : `ahead of ${familyName(ranked[1][0])} at ${pct(ranked[1][1])}`}.${top.length ? ` The most common styles were ${list(top)}.` : ''}`)
  } else if (known < MIN_COVERAGE) out.push('Too little of this listening has genre metadata to describe its sound.')
  const lead = [...c.artists].sort((a, b) => b.ms - a.ms)[0], before = previous && [...previous.artists].sort((a, b) => b.ms - a.ms)[0]
  if (lead) {
    out.push(before && before.key !== lead.key ? `${lead.name} came to the fore after ${before.name}, with ${pct(lead.share)} of the time.`
      : before ? `${lead.name} stayed at the fore, with ${pct(lead.share)} of the time.` : `${lead.name} was at the fore, with ${pct(lead.share)} of the time.`)
  }
  return tidy(out.join(' '))
}

export function genreNote(c: Untitled, change: Change | null): string {
  if (!change || change.genreShift == null) return ''
  const moves = change.genres.filter(g => g.id !== UNCLASSIFIED && Math.abs(g.points) >= 2).sort((a, b) => b.points - a.points)
  const up = moves[0]?.points > 0 ? moves[0] : null, down = moves.length && moves[moves.length - 1].points < 0 ? moves[moves.length - 1] : null
  if (!up && !down) return 'The balance of genres hardly moved: no family changed by two points or more.'
  const carriers = up ? c.genres.find(g => g.id === up.id)?.artists.slice(0, 2) ?? [] : []
  const parts: string[] = []
  if (up) parts.push(`${familyName(up.id)} gained the most, up ${Math.round(up.points)} points${carriers.length ? `; its most-played artists included ${list(carriers)}` : ''}.`)
  if (down) parts.push(`${familyName(down.id)} fell the furthest, down ${Math.round(-down.points)} points.`)
  return tidy(parts.join(' '))
}
