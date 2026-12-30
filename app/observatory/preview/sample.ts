/**
 * Invented results for the design preview, in the shape the models will produce.
 * Nothing here comes from the archive: names, dates and numbers are made up, and
 * every envelope is marked `simulated`, which the live Observatory page refuses.
 *
 * The same data is saved as analytics/tests/fixtures/observatory-sample.json so
 * the Python tests can check it. After a change, regenerate it with:
 *   UPDATE_SAMPLE=1 npx vitest run app/tests/observatory.test.tsx
 */
import { versionOf } from '@/analytics/site/observatory/schemas'
import type { ArchetypesResult, Community, Envelope, Episode, Feature, Interval, Network, NetworkKind, RankedForecast, RankedSong, ResultByFeature } from '@/analytics/site/observatory/schemas'

const START = '2029-01-01' // a Monday
const AS_OF = '2030-09-15'
const WEEKS = 89
const DAY = 86_400_000

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const week = (i: number) => addDays(START, i * 7)
const round = (n: number, places = 0) => Math.round(n * 10 ** places) / 10 ** places
const slug = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '-')

/** Seeded, so the preview looks the same on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function envelope<F extends Feature>(feature: F, model: string, result: ResultByFeature[F]): Envelope<F> {
  return {
    schema_version: versionOf(feature), feature, simulated: true, generated_at: `${AS_OF}T12:00:00Z`, data_start: START, data_end: AS_OF,
    model: { name: model, version: 'sample' }, validation: { passed: false, checks: [] }, result,
  }
}

// ─── 1. Obsessions ───────────────────────────────────────────────────────────

interface Recipe { type: 'track' | 'artist'; name: string; artist: string; from: number; rise: number; peak: number; halfLife: number; returns?: Array<[number, number]>; ongoing?: boolean }

const RECIPES: Recipe[] = [
  { type: 'track', name: 'Salt Lamp Weather', artist: 'Oda Vesperlin', from: 38, rise: 4, peak: 26, halfLife: 2.6, returns: [[58, 11]] },
  { type: 'artist', name: 'Paper Meridian', artist: 'Paper Meridian', from: 4, rise: 6, peak: 41, halfLife: 6.2, returns: [[34, 15]] },
  { type: 'track', name: 'Nine Small Rooms', artist: 'Halden Moorcroft', from: 14, rise: 2, peak: 19, halfLife: 1.4 },
  { type: 'artist', name: 'The Slow Harbourers', artist: 'The Slow Harbourers', from: 22, rise: 5, peak: 33, halfLife: 4.1 },
  { type: 'track', name: 'Cartographer’s Lullaby', artist: 'Paper Meridian', from: 30, rise: 3, peak: 15, halfLife: 3.3, returns: [[49, 8], [70, 10]] },
  { type: 'track', name: 'Glasshouse, 4 a.m.', artist: 'Tomas Reyelle', from: 55, rise: 1, peak: 31, halfLife: 1.1 },
  { type: 'artist', name: 'Junebird Arcade', artist: 'Junebird Arcade', from: 60, rise: 7, peak: 38, halfLife: 5.0 },
  { type: 'track', name: 'Understudy', artist: 'Junebird Arcade', from: 79, rise: 4, peak: 22, halfLife: 3.0, ongoing: true },
]

function episode(r: Recipe, i: number): Episode {
  const noise = random(100 + i)
  const top = r.from + r.rise
  const curve = (w: number) => {
    const rise = w <= top ? r.peak * ((w - r.from + 1) / (r.rise + 1)) ** 1.8 : r.peak * 0.5 ** ((w - top) / r.halfLife)
    return rise + (r.returns ?? []).reduce((s, [at, size]) => s + (w < at ? 0 : size * 0.5 ** ((w - at) / (r.halfLife * 0.8))), 0)
  }
  const lastEvent = Math.max(top, ...(r.returns ?? []).map(x => x[0]))
  const last = r.ongoing ? WEEKS - 1 : Math.min(WEEKS - 1, lastEvent + Math.ceil(r.halfLife * 3.6))
  const weekly = Array.from({ length: last - r.from + 1 }, (_, k) => {
    const w = r.from + k, f = curve(w)
    return { week: week(w), plays: w === top ? r.peak : Math.min(r.peak - 1, Math.max(0, Math.round(f + (noise() - 0.5) * Math.sqrt(f) * 1.5))), fitted: w < top ? null : round(f, 1) }
  })
  weekly[0].plays = Math.max(1, weekly[0].plays)
  const h = r.halfLife * 7
  return {
    id: `sample-${i + 1}`, entity_type: r.type, entity_id: slug(r.name), name: r.name, artist_name: r.artist, image_url: null,
    discovered_on: addDays(week(r.from), 2), peak_week: week(top), ended_on: r.ongoing ? null : addDays(week(last), 6),
    peak_plays: r.peak, total_plays: weekly.reduce((s, w) => s + w.plays, 0), duration_days: (last - r.from) * 7 + 5,
    half_life_days: { estimate: round(h), low: round(h * 0.78), high: round(h * 1.31), level: 0.8 },
    resurgences: (r.returns ?? []).map(x => week(x[0])), weekly,
  }
}

// ─── 2. Universe ─────────────────────────────────────────────────────────────

/** [name, projected minutes this year, community]; the order is the artist ranking. */
const ARTISTS: Array<[string, number, number]> = [
  ['Paper Meridian', 3120, 0], ['Junebird Arcade', 2940, 1], ['Oda Vesperlin', 2410, 0], ['The Slow Harbourers', 1980, 2],
  ['Tomas Reyelle', 1650, 3], ['Halden Moorcroft', 1490, 0], ['Velvet Almanack', 1310, 1], ['Mirrorpine', 1180, 2],
  ['Cass Ardenwell', 990, 3], ['Low Lanternists', 910, 2], ['Inkwell Sundays', 840, 0], ['Priya Solenne', 790, 1],
  ['Northbound Ferns', 720, 2], ['Marlo Quillfeather', 660, 3], ['The Tidy Ghosts', 610, 0], ['Saffron Dialect', 560, 1],
  ['Elm & Ivorysmith', 520, 2], ['Desmond Larkrise', 480, 3], ['Attic Weather', 440, 0], ['Neon Haberdash', 410, 1],
  ['Wren Castellary', 380, -1], ['Hollow Postcards', 350, 2], ['Juno Brackwater', 320, 3], ['Fernseed Union', 300, 0],
  ['Pocket Cathedral', 270, 1], ['Osric Vane Trio', 250, -1], ['Kestrel Motel', 230, 2], ['Lila Thornbury-Oh', 210, 3],
  ['Quiet Machinery Club', 190, 1], ['Bramblewick', 170, -1],
]
const LABELS: Record<NetworkKind, string[]> = {
  session: ['Late-night folk', 'Bright electronics', 'Slow guitars', 'Voices and piano'],
  collaboration: ['The Meridian circle', 'Arcade and friends', 'Harbour sessions', 'Reyelle’s guests'],
  similarity: ['Chamber folk', 'Synth pop', 'Dream pop', 'Contemporary soul'],
}
const CENTRES: Record<NetworkKind, Array<[number, number]>> = {
  session: [[270, 200], [715, 165], [375, 455], [770, 440]],
  collaboration: [[720, 440], [265, 430], [300, 165], [735, 165]],
  similarity: [[400, 170], [240, 420], [765, 250], [620, 470]],
}
/** Share of an artist's possible links that exist, per network. */
const DENSITY: Record<NetworkKind, number> = { session: 0.3, collaboration: 0.12, similarity: 0.4 }

const archiveMinutes = (m: number) => round(m * 1.7)

function network(kind: NetworkKind, seed: number): Network {
  const rnd = random(seed)
  // Networks disagree about a few artists, as real ones would.
  const group = ARTISTS.map(([, , c], i) => (kind !== 'session' && i > 8 && i % 7 === seed % 7 ? (c + 2) % 4 : c))
  const seen = [0, 0, 0, 0, 0]
  const pos = ARTISTS.map(([, m], i) => {
    const g = group[i] < 0 ? 4 : group[i]
    const k = seen[g]++
    const [cx, cy] = g === 4 ? [500, 310] : CENTRES[kind][g]
    const angle = k * 2.4 + g + rnd() * 0.6
    const spread = g === 4 ? 45 + k * 40 : 47 * Math.sqrt(k)
    return { x: cx + Math.cos(angle) * spread * 1.35, y: cy + Math.sin(angle) * spread, r: 7 + Math.sqrt(m) * 0.5 }
  })
  for (let pass = 0; pass < 60; pass++) {
    for (let a = 0; a < pos.length; a++) for (let b = a + 1; b < pos.length; b++) {
      const dx = pos[b].x - pos[a].x, dy = pos[b].y - pos[a].y
      const d = Math.sqrt(dx * dx + dy * dy) || 1, push = (pos[a].r + pos[b].r + 22 - d) / 2
      if (push <= 0) continue
      pos[a].x -= dx / d * push; pos[a].y -= dy / d * push
      pos[b].x += dx / d * push; pos[b].y += dy / d * push
    }
  }
  const edges: Network['edges'] = []
  const ids = ARTISTS.map(a => slug(a[0]))
  for (let a = 0; a < ARTISTS.length; a++) for (let b = a + 1; b < ARTISTS.length; b++) {
    const same = group[a] === group[b] && group[a] >= 0
    const hub = same && group.indexOf(group[a]) === a
    const roll = rnd()
    if (hub || roll < (same ? DENSITY[kind] : DENSITY[kind] * 0.09)) edges.push({ source: ids[a], target: ids[b], weight: round(0.25 + rnd() * 0.75, 2) })
  }
  const degree = ids.map(id => edges.filter(e => e.source === id || e.target === id).reduce((s, e) => s + e.weight, 0))
  const most = Math.max(...degree)
  const total = ARTISTS.reduce((s, a) => s + archiveMinutes(a[1]), 0)
  const communities: Community[] = LABELS[kind].map((label, g) => {
    const members = ARTISTS.map((_, i) => i).filter(i => group[i] === g)
    return { community_id: `c${g + 1}`, label, defining_artists: members.slice(0, 3).map(i => ids[i]), share_of_minutes: round(members.reduce((s, i) => s + archiveMinutes(ARTISTS[i][1]), 0) / total, 3) }
  })
  return {
    kind, edges, communities,
    nodes: ids.map((artist_id, i) => ({
      artist_id, x: round(pos[i].x / 1000, 3), y: round(pos[i].y / 620, 3),
      community_id: group[i] < 0 ? null : `c${group[i] + 1}`, centrality: round(degree[i] / most, 2),
    })),
  }
}

// ─── 3. Forecast ─────────────────────────────────────────────────────────────

const between = (estimate: number, spread: number): Interval =>
  ({ estimate: round(estimate), low: round(estimate - spread), high: round(estimate + spread), level: 0.8 })

function ranked(rows: Array<[string, string | null, number, number]>): RankedForecast[] {
  return rows.map(([name, artist_name, minutes, observed_rank], i) => ({
    rank: i + 1, name, artist_name, image_url: null, projected_minutes: between(minutes, minutes * 0.11), observed_rank,
  }))
}

/** Invented plays, from the minutes of a song of three and a half minutes. */
const rankedSongs = (rows: Parameters<typeof ranked>[0]): RankedSong[] => ranked(rows).map(({ projected_minutes: m, ...r }) => ({ ...r, projected_plays: { estimate: round(m.estimate / 3.5), low: round(m.low / 3.5), high: round(m.high / 3.5), level: m.level } }))

function forecast(): ResultByFeature['wrapped_forecast'] {
  const rnd = random(7)
  let sum = 0
  const trajectory: ResultByFeature['wrapped_forecast']['trajectory'] = [{ date: '2030-01-01', observed: 0, projected: null }]
  for (let d = 7; d < 258; d += 7) {
    sum += 7 * (112 + 26 * Math.sin(d / 38) + (rnd() - 0.5) * 70)
    trajectory.push({ date: addDays('2030-01-01', d), observed: round(sum), projected: null })
  }
  const observed = round(sum + 5 * 118)
  trajectory.push({ date: AS_OF, observed, projected: null })
  const left = 107, perDay = 117, sd = (d: number) => 1550 * Math.sqrt(d / left)
  const at = (d: number) => {
    const e = observed + perDay * d, s = sd(d)
    return { estimate: round(e), low50: round(e - 0.674 * s), high50: round(e + 0.674 * s), low90: round(Math.max(observed, e - 1.645 * s)), high90: round(e + 1.645 * s) }
  }
  for (let d = 1; d < left; d += 7) trajectory.push({ date: addDays(AS_OF, d), observed: null, projected: at(d) })
  trajectory.push({ date: '2030-12-31', observed: null, projected: at(left) })
  const total = between(observed + perDay * left, 1.282 * 1550)
  const past: Array<[string, number, number, string, number]> = [
    ['2030-02-01', -5900, 7600, 'Oda Vesperlin', 0.21], ['2030-03-01', -2700, 6300, 'Oda Vesperlin', 0.26], ['2030-04-01', 1900, 5400, 'Paper Meridian', 0.29],
    ['2030-05-01', 2600, 4700, 'Paper Meridian', 0.34], ['2030-06-01', 1300, 4000, 'Junebird Arcade', 0.35], ['2030-07-01', -300, 3300, 'Junebird Arcade', 0.38],
    ['2030-08-01', -900, 2800, 'Paper Meridian', 0.39], ['2030-09-01', -200, 2200, 'Paper Meridian', 0.43],
  ]
  const odds = [0.46, 0.35, 0.11, 0.04, 0.02]
  const nowRank = [2, 1, 3, 5, 4, 6, 8, 7, 9, 10]
  return {
    year: 2030, as_of: AS_OF, observed_minutes: observed, projected_minutes: total, trajectory,
    number_one: odds.map((probability, i) => ({ artist_id: slug(ARTISTS[i][0]), name: ARTISTS[i][0], image_url: null, probability })),
    rankings: {
      artists: ranked(ARTISTS.slice(0, 10).map(([n, m], i) => [n, null, m, nowRank[i]])),
      songs: rankedSongs([
        ['Understudy', 'Junebird Arcade', 512, 4], ['Salt Lamp Weather', 'Oda Vesperlin', 478, 1], ['Glasshouse, 4 a.m.', 'Tomas Reyelle', 431, 2], ['Cartographer’s Lullaby', 'Paper Meridian', 402, 3],
        ['Blue Hour Inventory', 'Paper Meridian', 366, 6], ['Tin Roof Theology', 'The Slow Harbourers', 340, 5], ['Second Coat', 'Velvet Almanack', 318, 7], ['Nine Small Rooms', 'Halden Moorcroft', 297, 8], ['Parallel Parking', 'Cass Ardenwell', 271, 10], ['Moss Season', 'Mirrorpine', 260, 9],
      ]),
      albums: ranked([
        ['The Paper Year', 'Paper Meridian', 1840, 1], ['Coin-Op Summer', 'Junebird Arcade', 1790, 3], ['Evening Instruments', 'Oda Vesperlin', 1510, 2], ['Low Tide, High Rooms', 'The Slow Harbourers', 1120, 4], ['Reyelle in Colour', 'Tomas Reyelle', 980, 5],
        ['Moorcroft at Home', 'Halden Moorcroft', 870, 7], ['Almanack', 'Velvet Almanack', 760, 6], ['Evergreen Static', 'Mirrorpine', 690, 8], ['Plain Speech', 'Cass Ardenwell', 540, 9], ['Lantern Law', 'Low Lanternists', 500, 10],
      ]),
    },
    snapshots: [
      ...past.map(([as_of, off, spread, leader, leader_probability]) => ({ as_of, projected_minutes: between(total.estimate + off, spread), leader, leader_probability })),
      { as_of: AS_OF, projected_minutes: total, leader: 'Paper Meridian', leader_probability: odds[0] },
    ],
  }
}

// ─── 4. States ───────────────────────────────────────────────────────────────

const FEATURES = ['New songs', 'New artists', 'Known songs', 'Known artists', 'Heavy rotation', 'Artist variety', 'Album in order']
const TYPES = [
  { id: 'selection', label: 'Selection', description: 'Many different artists, already known, and not what was on repeat that week.', z: [-0.5, -0.4, -0.6, -0.8, -1.2, 1.4, -0.4], artists: ['Oda Vesperlin', 'Halden Moorcroft', 'Inkwell Sundays'], albums: [['Evening Instruments', 'Oda Vesperlin'], ['Moorcroft at Home', 'Halden Moorcroft']] },
  { id: 'rotation', label: 'Rotation', description: 'Songs and artists heard often in the last days and months.', z: [-0.7, -0.5, 2.4, 1.9, 2.9, -0.7, -0.4], artists: ['Junebird Arcade', 'Tomas Reyelle'], albums: [['Coin-Op Summer', 'Junebird Arcade'], ['Reyelle in Colour', 'Tomas Reyelle']] },
  { id: 'discovery', label: 'Discovery', description: 'Songs and artists heard for the first time.', z: [4.1, 5.2, -2.4, -3.1, -1.4, 1.0, -0.3], artists: ['Priya Solenne', 'Wren Castellary', 'Saffron Dialect'], albums: [['Dialects', 'Saffron Dialect'], ['Castellary', 'Wren Castellary']] },
  { id: 'immersion', label: 'Immersion', description: 'Few artists, with albums played in order.', z: [1.6, -0.4, -1.8, 1.2, -1.3, -3.8, 4.3], artists: ['Paper Meridian', 'The Slow Harbourers', 'Mirrorpine'], albums: [['The Paper Year', 'Paper Meridian'], ['Low Tide, High Rooms', 'The Slow Harbourers']] },
] as const
const FAMILY_MIX = { indie: 0.34, folk: 0.27, electronic: 0.21, jazz: 0.18 }

function states(): ArchetypesResult {
  const rnd = random(31), BASE = [0.44, 0.31, 0.14, 0.11]
  const whole = (v: number[]) => { const t = v.reduce((a, b) => a + b, 0); return v.map(x => round(x / t, 3)) }
  const months = Array.from({ length: 18 }, (_, i) => {
    const at = i + 3
    return { month: `${2029 + Math.floor(at / 12)}-${String(at % 12 + 1).padStart(2, '0')}`, sessions: round(24 + rnd() * 30), shares: whole(BASE.map((b, j) => b * (0.75 + rnd() * 0.5) * (j === 3 && i > 8 ? 1.8 : 1))) }
  })
  // Every figure below is averaged from the same months, so they agree.
  const over = (all: typeof months) => { const n = all.reduce((t, m) => t + m.sessions, 0); return { sessions: n, shares: BASE.map((_, j) => all.reduce((t, m) => t + m.shares[j] * m.sessions, 0) / n) } }
  const range = (v: number, w: number) => ({ share: round(v, 3), low: round(v - w, 3), high: round(v + w, 3) })
  const linked = (name: string, i: number) => ({ name, image_url: null, share: round(0.09 - i * 0.02, 4), usual: round(0.05 - i * 0.012, 4), times: round(1.9 - i * 0.2, 2), sessions: 24 - i * 6 })
  const period = (id: string, all: typeof months, start: string, end: string, album: number) => {
    const { sessions, shares } = over(all)
    return {
      id, start, end, partial: id !== 'all', sessions, minutes: sessions * 62, mixed: 0.29, shares: shares.map(v => range(v, 0.025)), album_plays: round(album / sessions * 1.3, 4), album_sessions: album, repeated_plays: 0.031,
      music: TYPES.map(t => ({ artists: t.artists.map(linked), albums: t.albums.map(([name, artist_name], i) => ({ ...linked(name, i), artist_name })) })),
    }
  }
  const one = months.filter(m => m.month < '2030'), two = months.filter(m => m.month >= '2030'), a = over(one).shares, b = over(two).shares
  return {
    definition: { version: 1, provisional: true, learned_from: '2029-04-01', learned_until: AS_OF, sessions: over(months).sessions, features: FEATURES, middle: FEATURES.map(() => 0), spread: FEATURES.map(() => 1), archetypes: TYPES.map(t => [...t.z]), limit: 2.4 },
    archetypes: TYPES.map(t => ({ archetype_id: t.id, label: t.label, description: t.description, profile: FEATURES.map((feature, k) => ({ feature, z: t.z[k] })) })),
    typical: { average: [0.16, 0.08, 3, 40, 0.24, 3.9, 0.05], archetypes: [{ sessions: 330, values: [0.08, 0.03, 2, 24, 0.09, 4.4, 0.02] }, { sessions: 160, values: [0.03, 0.01, 11, 90, 0.7, 3.5, 0.03] }, { sessions: 40, values: [0.78, 0.55, 0, 1, 0.02, 4.2, 0.04] }, { sessions: 36, values: [0.45, 0.06, 0, 60, 0.05, 1.6, 0.66] }] },
    covered: 0.91,
    periods: [period('all', months, '2029-04-01', AS_OF, 41), period('2029', one, '2029-04-01', '2029-12-31', 6), period('2030', two, '2030-01-01', AS_OF, 35)],
    months,
    quarters: Array.from({ length: 6 }, (_, i) => {
      const all = months.slice(i * 3, i * 3 + 3), { sessions, shares } = over(all)
      return { quarter: `${all[0].month}-01`, sessions, shares: shares.map(v => round(v, 3)), unfit: round(0.03 + rnd() * 0.03, 3), limit: round(0.05 + 2.5 * Math.sqrt(0.05 * 0.95 / sessions), 3), alarm: false }
    }),
    changes: [{ before: '2029', after: '2030', shares: a.map((v, j) => range(b[j] - v, 0.03)) }],
    genres: ['all', '2029', '2030'].map(id => ({ id, classified: 0.94, usual: FAMILY_MIX, archetypes: [FAMILY_MIX, { indie: 0.4, folk: 0.2, electronic: 0.25, jazz: 0.15 }, { indie: 0.25, folk: 0.2, electronic: 0.25, jazz: 0.3 }, { indie: 0.45, folk: 0.25, electronic: 0.1, jazz: 0.2 }] })),
  }
}

export const SAMPLE = {
  obsession_analysis: envelope('obsession_analysis', 'burst detection with exponential decay', { episodes: RECIPES.map(episode) }),
  musical_universe: envelope('musical_universe', 'Leiden communities', {
    artists: ARTISTS.map(([name, m], i) => ({ artist_id: slug(name), name, image_url: null, minutes: archiveMinutes(m), plays: round(m * 1.7 / 3.4), first_heard: addDays(START, i * 13 % 500) })),
    networks: [network('session', 12), network('collaboration', 17), network('similarity', 24)],
  }),
  wrapped_forecast: envelope('wrapped_forecast', 'structural time series with simulation', forecast()),
  listening_states: envelope('listening_states', 'archetypal analysis', states()),
}
