/**
 * Genre families for the Eras page.
 *
 * MusicBrainz tags are free text ("britpop", "jazz rap", "british"). Each one is
 * placed in at most one family; the tag itself is kept as the subgenre. Tags that
 * say nothing about sound (places, decades, "seen live") are left out. The rules
 * run in order and the first match wins, so "jazz rap" is Hip-Hop, not Jazz, and
 * "indie folk" is Country & Folk, not Indie.
 */
export const FAMILIES = [
  { id: 'rock', name: 'Rock' },
  { id: 'indie', name: 'Indie & Alternative' },
  { id: 'folk', name: 'Country & Folk' },
  { id: 'pop', name: 'Pop' },
  { id: 'soul', name: 'R&B & Soul' },
  { id: 'hiphop', name: 'Hip-Hop' },
  { id: 'jazz', name: 'Jazz, Classical & World' },
  { id: 'electronic', name: 'Electronic & Dance' },
] as const
export type FamilyId = (typeof FAMILIES)[number]['id']
export const UNCLASSIFIED = 'unclassified'
export type GenreId = FamilyId | typeof UNCLASSIFIED
export const familyName = (id: GenreId) => FAMILIES.find(f => f.id === id)?.name ?? 'Unclassified'

const EXACT: Record<string, FamilyId> = {
  britpop: 'rock', madchester: 'indie', baggy: 'indie', merseybeat: 'rock', 'british invasion': 'rock', grunge: 'rock', emo: 'indie', 'midwest emo': 'indie',
  shoegaze: 'indie', slowcore: 'indie', 'dream pop': 'indie', 'jangle pop': 'indie', 'chamber pop': 'indie', 'art pop': 'indie', 'noise pop': 'indie', 'bedroom pop': 'indie',
  'indie pop': 'indie', 'baroque pop': 'indie', 'post-punk': 'indie', 'post-punk revival': 'indie', 'new wave': 'indie', 'post-rock': 'indie', 'art rock': 'indie', 'math rock': 'indie',
  indietronica: 'indie', 'dance-punk': 'indie', 'alternative dance': 'indie', 'neo-psychedelia': 'indie', 'singer-songwriter': 'folk', americana: 'folk', bluegrass: 'folk',
  'trip hop': 'electronic', 'hip house': 'electronic', plunderphonics: 'electronic', idm: 'electronic', ambient: 'electronic', edm: 'electronic', downtempo: 'electronic', chillout: 'electronic',
  dance: 'electronic', 'dance-pop': 'pop', electropop: 'pop', synthpop: 'pop', 'synth-pop': 'pop', 'europop': 'pop', 'power pop': 'rock', 'pop rap': 'hiphop', 'cloud rap': 'hiphop',
  grime: 'hiphop', drill: 'hiphop', trap: 'hiphop', 'lo-fi hip hop': 'hiphop', 'jazz-funk': 'soul', 'nu jazz': 'jazz', 'acid jazz': 'jazz', 'bossa nova': 'jazz', 'easy listening': 'pop', christmas: 'pop',
  'vocal jazz': 'jazz', swing: 'jazz', latin: 'jazz', reggae: 'jazz', dancehall: 'jazz', reggaeton: 'jazz', afrobeats: 'jazz', soundtrack: 'jazz', 'film score': 'jazz', musical: 'pop', 'boy band': 'pop', vaporwave: 'electronic',
}
const RULES: Array<[RegExp, FamilyId]> = [
  [/hip[- ]?hop|\brap\b|rapper|boom bap/, 'hiphop'],
  [/\b(folk|country|bluegrass|honky tonk|americana)\b/, 'folk'],
  [/r ?& ?b|\bsoul\b|\bfunk\b|motown|disco|gospel|quiet storm|new jack/, 'soul'],
  [/house|techno|trance|dubstep|drum and bass|\bdnb\b|garage(?! rock)|electro(?!pop)|\bedm\b|\bbass\b|breakbeat|big beat|rave|jungle|synthwave|hardstyle/, 'electronic'],
  [/\b(indie|alternative|alt)\b|shoegaze|emo\b|lo-?fi/, 'indie'],
  [/jazz|classical|orchestral|composer|baroque|opera|minimalism|world|afro|samba|salsa|flamenco|bolero|new age/, 'jazz'],
  [/rock|metal|punk|\bblues\b/, 'rock'],
  [/pop\b/, 'pop'],
]

const clean = (tag: string) => tag.toLowerCase().trim().replace(/\s+/g, ' ').replace(/hip-hop/, 'hip hop').replace('singer/songwriter', 'singer-songwriter').replace(/^(rnb|r and b|rhythm and blues)$/, 'r&b')

export function familyOf(tag: string): FamilyId | null {
  const t = clean(tag)
  return EXACT[t] ?? RULES.find(([re]) => re.test(t))?.[1] ?? null
}

export interface Tag { name: string; count: number }
export interface GenreWeight { family: FamilyId; sub: string; weight: number }

/** Broad tags say less than narrow ones when both are there: "rock" next to "britpop" counts half. */
export const BROAD = new Set(['rock', 'pop', 'hip hop', 'electronic', 'indie', 'alternative', 'folk', 'jazz', 'soul', 'country', 'dance', 'rap'])
const MAX_TAGS = 8

/** An artist's genres as weights that add up to 1; empty when no tag names a sound. */
export function genreWeights(tags: Tag[]): GenreWeight[] {
  const placed = new Map<string, GenreWeight>()
  for (const t of [...tags].sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))) {
    const family = familyOf(t.name), sub = clean(t.name)
    if (!family || !(t.count > 0) || placed.has(sub) || placed.size >= MAX_TAGS) continue
    placed.set(sub, { family, sub, weight: t.count })
  }
  const all = [...placed.values()]
  if (all.some(g => !BROAD.has(g.sub))) for (const g of all) if (BROAD.has(g.sub)) g.weight /= 2
  const total = all.reduce((s, g) => s + g.weight, 0)
  return all.map(g => ({ ...g, weight: g.weight / total }))
}
