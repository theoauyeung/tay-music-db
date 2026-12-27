/**
 * The songs of a public Spotify playlist, read from the player that Spotify offers for other
 * websites. That needs no account or key, but Spotify does not document it: if it ever
 * changes, this says so and pasting the list still works. The player lists 100 songs at most.
 */
import type { Line } from './parse'

export class Unreadable extends Error {}

export function songsIn(html: string): { name: string; lines: Line[] } | null {
  const m = /<script id="__NEXT_DATA__"[^>]*>([^]*?)<\/script>/.exec(html)
  if (!m) return null
  try {
    const entity = JSON.parse(m[1])?.props?.pageProps?.state?.data?.entity
    if (!entity) return null
    const rows: Array<{ uri?: string; title?: string; subtitle?: string }> = entity.trackList?.length ? entity.trackList
      : entity.type === 'track' ? [{ uri: entity.uri, title: entity.name, subtitle: (entity.artists ?? []).map((a: { name: string }) => a.name).join(', ') }] : []
    return {
      name: String(entity.name ?? ''),
      lines: rows.flatMap(t => {
        const id = /^spotify:track:([A-Za-z0-9]{22})$/.exec(t.uri ?? '')?.[1], artist = t.subtitle?.replace(/\u00a0/g, ' ').trim(), title = t.title?.trim()
        return id && artist && title ? [{ text: `${title} – ${artist}`, parts: [[title, artist] as [string, string]], spotify: id }] : []
      }),
    }
  } catch { return null }
}

export async function readSpotify(kind: 'playlist' | 'track', id: string): Promise<{ name: string; lines: Line[] }> {
  let html = ''
  try {
    const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TayMusicDB/0.1)' }, signal: AbortSignal.timeout(10_000), cache: 'no-store' })
    if (res.ok) html = await res.text()
  } catch { /* told below */ }
  const found = songsIn(html)
  if (!found?.lines.length) throw new Unreadable(`Spotify did not show this ${kind}. It has to be public; otherwise paste the songs as text.`)
  return found
}
