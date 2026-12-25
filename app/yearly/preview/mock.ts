/**
 * An invented year, for the public design preview and the tests. Every artist, song and
 * play here is made up. It fills an in-memory database, which the real engine then
 * reads, so the preview exercises the production code without touching its data.
 */
import { FakeDb } from '@/data/database/memory'
import { fromZonedTime } from 'date-fns-tz'
import { addDays } from '@/analytics/site/calendar'

export const MOCK_TIMEZONE = 'America/Los_Angeles'
const at = (local: string) => fromZonedTime(local, MOCK_TIMEZONE)

export const STAGES = {
  january: { name: 'January', note: 'locked', now: at('2027-01-18T12:00:00') },
  february: { name: 'February', note: 'one month', now: at('2027-02-01T09:00:00') },
  july: { name: 'July', note: 'six months', now: at('2027-07-14T18:00:00') },
  december: { name: 'Year-end', note: 'complete', now: at('2028-01-01T09:00:00') },
} as const
export type Stage = keyof typeof STAGES

const ARTISTS = [
  'Vesper Lane', 'Harbour Choir', 'Ines Okafor', 'The Paper Satellites', 'Moth Season', 'Juniper Vale', 'Cold Atlas', 'Marrow & Tide',
  'Odette Brandt', 'Slow Meridian', 'Kestrel Youth', 'Lena Quist', 'Night Orchard', 'The Tin Prophets', 'Sable Coast', 'Amaro Finch',
  'Glass Parade', 'Halcyon Drive', 'Wren Castellan', 'Low Lantern', 'Pilot Garden', 'Theo Marchetti Trio', 'Velvet Almanac', 'North Pier',
  'Saint Ferro', 'Bright Machinery', 'Alma Reyes', 'Copper Hymnal', 'The Understudies', 'Fathom Five', 'Lilac Division', 'Osei Park',
]
const FIRST = ['Quiet', 'Paper', 'Silver', 'Second', 'Broken', 'Golden', 'Winter', 'Hollow', 'Electric', 'Distant', 'Blue', 'Wild']
const LAST = ['Harbour', 'Signal', 'Garden', 'Letters', 'Weather', 'Rooms', 'Motorway', 'Animals', 'Daylight', 'Mirrors', 'Theatre', 'Rivers']
const PALETTES = [['#C96F4A', '#F0D9B5', '#3B2F2F'], ['#2F4B5C', '#9DB5B2', '#E9E3D2'], ['#6B705C', '#CB997E', '#FFE8D6'], ['#8D5B73', '#E7C8B7', '#3A2C3A'], ['#B08D3C', '#F4EBD0', '#22333B'], ['#4A5A40', '#DAD7CD', '#A3B18A'], ['#A44A3F', '#D4C2AD', '#1F2A30'], ['#5D6D8A', '#E8D8C4', '#C08552']]

const IMAGE = 'https://preview.invalid/'
/** Abstract covers and portraits, drawn so that no real artwork stands in for invented music. */
function draw(kind: string, n: number): string {
  const [a, b, c] = PALETTES[n % PALETTES.length]
  const shape = kind === 'artist'
    ? `<circle cx="50" cy="42" r="17" fill="${b}"/><path d="M14 100c0-24 16-36 36-36s36 12 36 36z" fill="${c}"/>`
    : [`<circle cx="50" cy="50" r="${22 + n % 14}" fill="${b}"/><rect y="50" width="100" height="50" fill="${c}" opacity=".75"/>`,
      `<rect x="16" y="16" width="${30 + n % 30}" height="68" fill="${b}"/><circle cx="70" cy="68" r="18" fill="${c}"/>`,
      `<path d="M0 100 50 ${10 + n % 30} 100 100z" fill="${b}"/><path d="M30 100 70 45 100 100z" fill="${c}"/>`,
      `<path d="M0 30h100v14H0zM0 58h100v${6 + n % 14}H0z" fill="${b}"/><circle cx="28" cy="50" r="14" fill="${c}"/>`][n % 4]
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${a}"/>${shape}</svg>`)}`
}
/** The engine accepts only https images, so drawings are put in once it is done. */
export const withDrawings = <T>(data: T): T =>
  JSON.parse(JSON.stringify(data).replace(/https:\/\/preview\.invalid\/(artist|album)\/(\d+)/g, (_, kind, n) => draw(kind, Number(n))))

/** Mulberry32: the same year every time. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const uuid = (kind: number, n: number) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`

/** How much artist `i` is played in month `m` (0–11): favourites rise and fade, one goes away, one arrives late. */
function appetite(i: number, m: number): number {
  const base = 10 / (i + 3)
  if (i === 0) return m < 3 ? 6 : 0.7
  if (i === 1) return m < 2 ? 2 : m < 9 ? 5.5 : 3
  if (i === 2) return m < 5 ? 1.8 : 10
  if (i === 4) return m === 3 || m === 4 ? 0 : 3
  if (i === 7) return m < 2 ? 0 : 3.4
  return base * (1 + 0.6 * Math.sin(m + i))
}

/** Everything played from `from` (local date) until `now`. */
export function mockDb(now: Date, { from = '2027-01-01', skipMonths = [] as number[] } = {}): FakeDb {
  const db = new FakeDb()
  const rnd = random(2027)
  ARTISTS.forEach((_, i) => {
    db.rows('artists').push({ artist_mbid: uuid(1, i), image_broken: false, photo_url: `${IMAGE}artist/${i}` })
    for (const k of [0, 1]) db.rows('albums').push({ release_group_mbid: uuid(2, i * 2 + k), artwork_url: `${IMAGE}album/${i * 2 + k}`, mb_title: null, spotify_release_name: null, display_name_override: null })
  })
  const album = (i: number, k: number) => `${FIRST[(i * 5 + k * 3) % 12]} ${LAST[(i * 7 + k * 5) % 12]}`
  let n = 0
  for (let day = from; ; day = addDays(day, 1)) {
    const start = at(`${day}T07:30:00`)
    if (start > now) break
    const month = Number(day.slice(5, 7)) - 1
    if (skipMonths.includes(month + 1) || (rnd() < 0.05 && day !== from)) continue
    const weights = ARTISTS.map((_, i) => appetite(i, month))
    const total = weights.reduce((a, b) => a + b, 0)
    const count = Math.round(12 + rnd() * 26 + (month === 9 ? 14 : 0))
    const obsession = rnd() < 0.04 ? 6 + Math.floor(rnd() * 5) : 0
    let t = start.getTime()
    let last: [number, number] | null = null
    for (let p = 0; p < count; p++) {
      let r = rnd() * total, i = 0
      while (i < weights.length - 1 && (r -= weights[i]) > 0) i++
      let song = Math.floor(rnd() ** 2 * 14)
      if (obsession > p && last) [i, song] = last
      last = [i, song]
      const length = 150_000 + (i * 37 + song * 53) % 160 * 1000
      const skipped = rnd() < 0.06
      if (rnd() < 0.12) t += rnd() * 3 * 3_600_000 // a pause between sittings
      t += skipped ? 12_000 : length
      if (t > now.getTime()) break
      // An artist who is away is not a guest either, so a break or a first appearance is a clean one
      const other = (i + 5) % ARTISTS.length
      const guest = song === 3 && appetite(other, month) > 0 ? other : null
      const names = [ARTISTS[i], ...(guest == null ? [] : [ARTISTS[guest]])]
      const title = `${LAST[(i + song * 5) % 12]} ${['at Night', 'Again', 'for Two', 'in Reverse', 'No. 9'][(i + song) % 5]}${guest == null ? '' : ` (feat. ${ARTISTS[guest]})`}`
      const k = song % 2
      db.rows('listens').push({
        id: `mock-${String(++n).padStart(6, '0')}`, listened_at: new Date(t).toISOString(), source: 'listenbrainz', canonical_key: `mock-${n}`,
        track_name: title, artist_name: names.join(', '), album_name: album(i, k), duration_ms: length,
        recording_mbid: uuid(3, i * 100 + song), artist_mbid: uuid(1, i), release_group_mbid: uuid(2, i * 2 + k),
        sp_names: names, sp_ids: null, sp_release: [ARTISTS[i]],
      })
      // Who is credited on the recording, which ties each name to its artist
      if (!db.rows('artist_credits').some(c => c.entity_mbid === uuid(3, i * 100 + song))) {
        [i, ...(guest == null ? [] : [guest])].forEach((who, position) => db.rows('artist_credits').push({
          entity_type: 'recording', entity_mbid: uuid(3, i * 100 + song), artist_mbid: uuid(1, who), credited_name: ARTISTS[who], join_phrase: position === 0 && guest != null ? ' feat. ' : '', position,
        }))
      }
    }
  }
  db.rows('sync_log').push({ id: 'sync', sync_type: 'incremental', status: 'completed', started_at: now.toISOString(), completed_at: now.toISOString() })
  return db
}
