/**
 * The archive behind the Forecast pages: earlier forecasts, the simulated years, and what happened.
 * Made by analytics/models/observatory/forecast/forecast_archive.py, stored by data/jobs/observatory.ts.
 *
 * Everything here is counted from simulated years. Nothing is drawn at random, and nothing
 * here changes the official forecast.
 */
import type { Interval } from './schemas'

export type Kind = 'artists' | 'songs' | 'albums'
export const KINDS: Kind[] = ['artists', 'songs', 'albums']
export interface Name { name: string; artist_name: string | null; image_url: string | null }
export type Names = Record<Kind, Record<string, Name>>

/** Someone who may still finish in the top ten. Minutes for artists and albums, plays for songs. */
export interface Contender {
  id: string
  /** Rank on the day of the forecast; null when not heard yet that year. */
  now: number | null
  /** Projected rank, by median. */
  place: number
  so_far: number
  low: number; estimate: number; high: number
  first: number; top5: number; top10: number
  /** Chance of finishing 1st, 2nd, ... 10th. */
  places: number[]
  /** Share of listening in the last four weeks, and in the year so far. */
  lately: number; share: number
}

export interface Settings { kept: number; of: number; memory: [number, number]; drift: [number, number]; pull?: [number, number] }
export type PathPoint = [date: string, low90: number, low50: number, middle: number, high50: number, high90: number]

export interface PastForecast extends Record<Kind, Contender[]> {
  /** Last day the forecast knew. The eve of the year for its first one. */
  as_of: string
  how: 'published' | 'replayed'
  made_on: string
  model: string
  observed: number
  total: Interval
  path: PathPoint[]
  settings: { level: Settings; shares: Settings }
}
export interface ForecastYear { year: number; names: Names; forecasts: PastForecast[] }

/** What was heard in a year. For each kind: [rank, amount] of everything played, by ID. */
export interface Outcome extends Record<Kind, Record<string, [rank: number, amount: number]>> {
  year: number
  until: string
  complete: boolean
  total: number
  running: Array<[date: string, minutes: number]>
  /** Names of the top ten. */
  names: Names
}
/** Rank and amount at the end; no rank when it was not played at all. */
export const ended = (o: Outcome, kind: Kind, id: string) => ({ rank: o[kind][id]?.[0] ?? null, amount: o[kind][id]?.[1] ?? 0 })

/** 2,000 years in columns. Text fields are little-endian numbers in base64. */
export interface FuturesFile {
  as_of: string; year: number; draws: number; observed: number; dates: string[]
  ids: string[]; so_far: number[]; places: number; with_path: number
  total: string; top: string; amount: string; path: string
}
export interface ScenarioFile {
  as_of: string; year: number; draws: number; observed: number
  /** How long a change can last, in days. The last one is the rest of the year. */
  days: number[]
  ids: string[]; so_far: number[]; others: number; scale: number
  future: string; others_so_far: string; total: string
}
export interface ForecastArchive { years: ForecastYear[]; outcomes: Outcome[]; packs: Array<{ as_of: string; futures: FuturesFile | null; scenario: ScenarioFile | null }> }

// ─── Files ───────────────────────────────────────────────────────────────────

export const yearFileOf = (year: number | string) => `forecast/${year}.json`
export const outcomeFileOf = (year: number | string) => `forecast/outcome-${year}.json`
/** The years that have an outcome, oldest first. */
export const YEARS_FILE = 'forecast/years.json'
export const packFile = (what: 'futures' | 'scenario', date: string) => `forecast/${what}-${date}.json`

/** A year is forecast in public from 1 February, like the annual edition: the first forecast knows all of January. */
export const opensOn = (year: number) => `${year}-02-01`
export const isOpen = (year: number, lastDay: string) => lastDay >= `${year}-01-31`

export const isMonthEnd = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).getUTCDate() === 1
/** The file with the simulated years of a forecast; null when only its summary was kept. */
export const packOf = (f: PastForecast, newest: string) => (f.as_of === newest ? 'current' : isMonthEnd(f.as_of) ? f.as_of : null)

/**
 * Add new forecasts to a stored year. One that is stored stays exactly as it was, published or
 * replayed, so a later model or a corrected archive cannot make an old forecast look better.
 */
export function keepForecasts(saved: ForecastYear | null, fresh: ForecastYear): { year: ForecastYear; added: string[] } {
  const have = new Set(saved?.forecasts.map(f => f.as_of))
  const added = fresh.forecasts.filter(f => !have.has(f.as_of))
  const names = Object.fromEntries(KINDS.map(k => [k, { ...fresh.names[k], ...saved?.names[k] }])) as Names
  return { year: { year: fresh.year, names, forecasts: [...(saved?.forecasts ?? []), ...added].sort((a, b) => a.as_of.localeCompare(b.as_of)) }, added: added.map(f => f.as_of) }
}

/** An outcome with only what a page compares: thousands of songs stay behind. */
export function outcomeFor(o: Outcome, y: ForecastYear): Outcome {
  const kept = KINDS.map(k => [k, Object.fromEntries(Object.entries(o[k]).filter(([id, [rank]]) => rank <= 10 || y.names[k][id]))])
  return { ...o, ...Object.fromEntries(kept) }
}

// ─── Counting ────────────────────────────────────────────────────────────────

function bytes(text: string): ArrayBuffer {
  const raw = atob(text), out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out.buffer
}
/** As numpy does it: between two values when the mark falls between them. */
export function quantile(sorted: ArrayLike<number>, q: number) {
  const at = (sorted.length - 1) * q, i = Math.floor(at)
  return sorted[i] + (at - i) * ((sorted[i + 1] ?? sorted[i]) - sorted[i])
}
const range = (values: Float64Array): Interval => {
  const v = values.slice().sort()
  return { estimate: quantile(v, 0.5), low: quantile(v, 0.1), high: quantile(v, 0.9), level: 0.8 }
}

/** `n` is the number of the artist in `ids`; null for music not heard yet. */
export interface Finisher { n: number | null; amount: number; path: number[] | null }
export interface SimulatedYear { total: number[]; top: Finisher[] }

export function openFutures(f: FuturesFile) {
  const total = new Uint32Array(bytes(f.total)), top = new Uint16Array(bytes(f.top)), amount = new Uint32Array(bytes(f.amount)), path = new Uint32Array(bytes(f.path))
  const steps = f.dates.length, name = (v: number) => (v === 65535 ? null : v)
  return {
    winners: Array.from({ length: f.draws }, (_, i) => name(top[i * f.places])),
    /** The total of every year on one of the dates, from low to high. */
    totalsOn: (d: number) => Float64Array.from({ length: f.draws }, (_, i) => total[i * steps + d]).sort(),
    finals: Array.from({ length: f.draws }, (_, i) => total[(i + 1) * steps - 1]),
    year: (i: number): SimulatedYear => ({
      total: [...total.subarray(i * steps, (i + 1) * steps)],
      top: Array.from({ length: f.places }, (_, p) => {
        const from = (i * f.with_path + p) * steps
        return { n: name(top[i * f.places + p]), amount: amount[i * f.places + p], path: p < f.with_path ? [...path.subarray(from, from + steps)] : null }
      }),
    }),
  }
}
export type Futures = ReturnType<typeof openFutures>

/** A change of habits. Artists by their number in `ids`. */
export interface Plan {
  /** Place in `days`: how long it lasts. Afterwards every simulated year goes on as it would have. */
  span: number
  /** 0.2: a fifth more of everything. */
  volume: number
  /** Listening on top of everything else. */
  extra: { who: number; minutes: number } | null
  /** `part` of what `from` would have got goes to `to`. The total stays the same. */
  move: { from: number; to: number; part: number } | null
  /** Nothing more of `who`. `spread`: that time goes to everyone else instead of being lost. */
  stop: { who: number; spread: boolean } | null
}
export const NO_CHANGE: Plan = { span: 0, volume: 0, extra: null, move: null, stop: null }

export interface Projected { n: number; place: number; range: Interval; first: number; top5: number; top10: number }
export interface Projection { total: Interval; artists: Projected[] }

export function openScenario(s: ScenarioFile) {
  const future = new Uint16Array(bytes(s.future)), start = new Float32Array(bytes(s.others_so_far)), total = new Float32Array(bytes(s.total))
  const named = s.ids.length, all = named + s.others, lengths = s.days.length, last = lengths - 1

  /** Change each of the simulated years, then rank it again. In this order: stop, move, volume, extra. */
  return function project(plan: Plan): Projection {
    const { span, volume, extra, move, stop } = plan
    const finals = Array.from({ length: named }, () => new Float64Array(s.draws)), totals = new Float64Array(s.draws)
    const counts = Array.from({ length: named }, () => [0, 0, 0])
    const changed = new Float64Array(all), value = new Float64Array(all)
    for (let i = 0; i < s.draws; i++) {
      const at = (a: number, length: number) => future[(i * all + a) * lengths + length] / s.scale
      const whole = total[i * lengths + span]
      let sum = whole
      for (let a = 0; a < all; a++) changed[a] = at(a, span)
      if (stop) {
        const freed = Math.min(changed[stop.who], whole)
        if (stop.spread && whole - freed > 1) for (let a = 0; a < all; a++) changed[a] *= whole / (whole - freed)
        else sum -= freed
        changed[stop.who] = 0
      }
      if (move && move.from !== move.to) {
        const part = changed[move.from] * move.part
        changed[move.from] -= part
        changed[move.to] += part
      }
      for (let a = 0; a < all; a++) changed[a] *= 1 + volume
      sum *= 1 + volume
      if (extra) { changed[extra.who] += extra.minutes * s.days[span]; sum += extra.minutes * s.days[span] }

      totals[i] = s.observed + total[i * lengths + last] - whole + sum
      for (let a = 0; a < all; a++) value[a] = (a < named ? s.so_far[a] : start[i * s.others + a - named]) + at(a, last) - at(a, span) + changed[a]
      const order = Array.from(value.keys()).sort((a, b) => value[b] - value[a])
      for (let p = 0; p < Math.min(10, all); p++) {
        const c = counts[order[p]]
        if (!c) continue // someone without a name
        if (p === 0) c[0]++
        if (p < 5) c[1]++
        c[2]++
      }
      for (let a = 0; a < named; a++) finals[a][i] = value[a]
    }
    const rows = finals.map((v, n) => ({ n, range: range(v), first: counts[n][0] / s.draws, top5: counts[n][1] / s.draws, top10: counts[n][2] / s.draws }))
    return { total: range(totals), artists: rows.sort((a, b) => b.range.estimate - a.range.estimate).map((r, i) => ({ ...r, place: i + 1 })) }
  }
}

/**
 * A forecast against a year that is not over: what it projected for the last date that has been
 * heard, and what was heard by then. Null when none of its dates has passed yet.
 */
export function onTheWay(f: PastForecast, o: Outcome) {
  const point = f.path.filter(([d]) => d <= o.until).at(-1)
  if (!point) return null
  const [date, low, , middle, , high] = point, day = (d: string) => Date.parse(`${d}T00:00:00Z`)
  // Kept once a week: between two dates, in proportion
  const i = o.running.findIndex(([d]) => d >= date), [d1, v1] = o.running[i], [d0, v0] = o.running[i - 1] ?? o.running[i]
  const heard = d1 === d0 ? v1 : v0 + (v1 - v0) * (day(date) - day(d0)) / (day(d1) - day(d0))
  return { date, middle, heard, inside: heard >= low && heard <= high }
}

// ─── Reading the archive ─────────────────────────────────────────────────────

/** Below fifth place today, or not heard yet, and projected to finish higher, with at least one chance in twenty of a new height: the top five or the top ten. On the eve of a year nobody has a place yet. */
export const darkHorses = (rows: Contender[]) => !rows.some(r => r.now != null) ? [] : rows
  .filter(r => (r.now == null || r.now > 5) && (r.now == null || r.place < r.now) && r.top10 >= 0.05 && !(r.now != null && r.now <= 10 && r.top5 < 0.05))
  .sort((a, b) => b.top10 - a.top10 || a.place - b.place)

/** The forecast at least `days` before another one, or null. */
export function before(all: PastForecast[], f: PastForecast, days: number): PastForecast | null {
  const until = new Date(Date.parse(`${f.as_of}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
  return all.filter(x => x.as_of <= until).at(-1) ?? null
}
