/**
 * Invented results for the design preview, in the shape the models will produce.
 * Nothing here comes from the archive: names, dates and numbers are made up, and
 * every envelope is marked `simulated`, which the live Observatory page refuses.
 *
 * The same data is saved as analytics/tests/fixtures/observatory-sample.json so
 * the Python tests can check it. After a change, regenerate it with:
 *   UPDATE_SAMPLE=1 npx vitest run app/tests/observatory.test.tsx
 */
import type { Community, Envelope, Episode, Feature, Interval, Network, NetworkKind, RankedForecast, RankedSong, ResultByFeature, StatesResult } from '@/analytics/site/observatory/schemas'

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
    schema_version: 1, feature, simulated: true, generated_at: `${AS_OF}T12:00:00Z`, data_start: START, data_end: AS_OF,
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

const FEATURES = ['Volume', 'Artist diversity', 'Repetition', 'Discovery', 'Album completion', 'Session length']
const person = (name: string) => ({ name, image_url: null })
const record = (name: string, artist_name: string) => ({ name, artist_name, image_url: null })

const STATES = [
  { label: 'Deep exploration', description: 'Many unfamiliar artists, few repeats, long sessions.', z: [0.5, 1.6, -1.3, 1.8, -0.4, 0.7], artists: ['Priya Solenne', 'Wren Castellary', 'Saffron Dialect'], albums: [['Dialects', 'Saffron Dialect'], ['Castellary', 'Wren Castellary']] },
  { label: 'Comfort listening', description: 'A small circle of familiar artists, in short sessions.', z: [-0.6, -0.8, 0.5, -1.2, -0.3, -0.7], artists: ['Oda Vesperlin', 'Halden Moorcroft', 'Inkwell Sundays'], albums: [['Evening Instruments', 'Oda Vesperlin'], ['Moorcroft at Home', 'Halden Moorcroft']] },
  { label: 'Album immersion', description: 'Records played from start to finish.', z: [0.8, -0.2, -0.6, 0.1, 1.9, 1.2], artists: ['Paper Meridian', 'The Slow Harbourers', 'Mirrorpine'], albums: [['The Paper Year', 'Paper Meridian'], ['Low Tide, High Rooms', 'The Slow Harbourers']] },
  { label: 'Song obsession', description: 'One or two songs, over and over.', z: [0.2, -1.5, 2.0, -0.7, -1.1, -0.2], artists: ['Junebird Arcade', 'Tomas Reyelle'], albums: [['Coin-Op Summer', 'Junebird Arcade'], ['Reyelle in Colour', 'Tomas Reyelle']] },
]
/** [state, weeks], in order; adds up to WEEKS. */
const RUNS: Array<[number, number]> = [[0, 6], [2, 5], [1, 8], [3, 4], [0, 5], [1, 7], [2, 6], [3, 5], [1, 6], [0, 4], [2, 7], [1, 9], [3, 3], [0, 5], [3, 4], [2, 5]]

function states(): StatesResult {
  const rnd = random(31)
  const seq = RUNS.flatMap(([s, n]) => Array<number>(n).fill(s))
  const id = (s: number) => `s${s + 1}`
  const runsOf = (s: number) => RUNS.filter(r => r[0] === s)
  // Every summary below is counted from the same sequence, so the figures agree.
  const transitions = STATES.map((_, a) => {
    const next = STATES.map((_, b) => seq.filter((s, i) => i > 0 && seq[i - 1] === a && s === b).length)
    const all = next.reduce((x, y) => x + y, 0)
    return next.map(n => round(n / all, 3))
  })
  return {
    states: STATES.map((s, i) => ({
      state_id: id(i), label: s.label, description: s.description,
      share_of_weeks: round(seq.filter(x => x === i).length / seq.length, 3),
      average_weeks: round(runsOf(i).reduce((t, r) => t + r[1], 0) / runsOf(i).length, 1),
      profile: FEATURES.map((feature, k) => ({ feature, z: s.z[k] })),
      artists: s.artists.map(person), albums: s.albums.map(([n, a]) => record(n, a)),
    })),
    current: { state_id: id(2), probability: 0.84, since: week(WEEKS - 5) },
    timeline: seq.map((s, i) => {
      const edge = seq[i - 1] !== s || seq[i + 1] !== s
      return { week: week(i), state_id: id(s), probability: i === WEEKS - 1 ? 0.84 : round(edge ? 0.55 + rnd() * 0.2 : 0.82 + rnd() * 0.16, 2) }
    }),
    transitions,
  }
}

export const SAMPLE = {
  obsession_analysis: envelope('obsession_analysis', 'burst detection with exponential decay', { episodes: RECIPES.map(episode) }),
  musical_universe: envelope('musical_universe', 'Leiden communities', {
    artists: ARTISTS.map(([name, m], i) => ({ artist_id: slug(name), name, image_url: null, minutes: archiveMinutes(m), plays: round(m * 1.7 / 3.4), first_heard: addDays(START, i * 13 % 500) })),
    networks: [network('session', 12), network('collaboration', 17), network('similarity', 24)],
  }),
  wrapped_forecast: envelope('wrapped_forecast', 'structural time series with simulation', forecast()),
  listening_states: envelope('listening_states', 'hidden Markov model', states()),
}
