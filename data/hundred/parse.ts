/** Reads a pasted list of songs, one per line, and links to Spotify songs and playlists. */
export interface Line {
  text: string
  /** The line cut in two at each place that could divide title and artist; which is which is found out later. */
  parts: Array<[string, string]>
  spotify?: string
}

const SPOTIFY = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(track|playlist)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/
export function spotifyLink(text: string): { kind: 'track' | 'playlist'; id: string } | null {
  const m = SPOTIFY.exec(text)
  return m ? { kind: m[1] as 'track' | 'playlist', id: m[2] } : null
}

const quotes = (s: string) => s.trim().replace(/^["“”'‘’]+(.*?)["“”'‘’]+$/, '$1').trim()

export function parseLine(raw: string): Line {
  const link = spotifyLink(raw)
  if (link?.kind === 'track') return { text: raw.trim(), parts: [], spotify: link.id }
  const text = raw.replace(/\s+/g, ' ').trim(), parts: Line['parts'] = []
  const cut = (at: number, size: number) => { const a = quotes(text.slice(0, at)), b = quotes(text.slice(at + size)); if (a && b) parts.push([a, b]) }
  if (raw.includes('\t')) { const [a, b] = raw.trim().split(/\t+/); if (a && b) parts.push([quotes(a), quotes(b)]) }
  for (const m of text.matchAll(/ [-–—|] | by /gi)) cut(m.index, m[0].length)
  return { text, parts }
}

/** Numbers in front go, but not the one in "99 Problems": only "1." and "1)", or a number that counts the lines. */
export function parseList(pasted: string): Line[] {
  const lines = pasted.split(/\r?\n/).map(l => l.replace(/^\s*[•*]\s+/, '').trim()).filter(Boolean)
  const counted = lines.length > 1 && lines.every((l, i) => new RegExp(`^#?0*${i + 1}(?!\\d)`).test(l))
  return lines.map(l => parseLine(counted ? l.replace(/^#?\d+\s*[.):–—-]?\s*/, '') || l : l.replace(/^(?:#\d{1,3}[.):]?|\d{1,3}[.)])\s+/, '')))
}
