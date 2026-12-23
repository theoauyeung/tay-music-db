import { normName } from '@/analytics/site/attribution'
import { searchArtists, type SearchArtist } from './client'

const quote = (s: string) => `"${s.replace(/([\\"])/g, '\\$1')}"`
const votes = (a: SearchArtist) => (a.tags ?? []).reduce((s, t) => s + Math.max(0, t.count), 0)

/** Of several artists with one name, the most tagged: the one people listen to. An alias counts only when no artist has the name itself. */
export function pickArtist(name: string, found: SearchArtist[], aliases = false): SearchArtist | null {
  const key = normName(name)
  const best = (xs: SearchArtist[]) => xs.sort((a, b) => votes(b) - votes(a) || b.score - a.score || (a.id < b.id ? -1 : 1))[0] ?? null
  return best(found.filter(a => normName(a.name) === key))
    ?? (aliases ? best(found.filter(a => a.aliases?.some(x => normName(x.name) === key))) : null)
}

/**
 * MusicBrainz ID and tags for artists known by name. All are asked for at once;
 * those not in the answer again one by one, with their aliases ("Kanye West" is
 * filed under "Ye"). Null: MusicBrainz did not answer. Missing: not found.
 */
export async function tagsByName(names: string[]): Promise<Map<string, SearchArtist> | null> {
  const together = await searchArtists(names.map(n => `artist:${quote(n)}`).join(' OR '))
  if (!together) return null
  const out = new Map<string, SearchArtist>()
  for (const name of names) {
    let hit = pickArtist(name, together)
    if (!hit) {
      const alone = await searchArtists(`artist:${quote(name)} OR alias:${quote(name)}`)
      if (!alone) return null
      hit = pickArtist(name, alone, true)
    }
    if (hit) out.set(name, hit)
  }
  return out
}
