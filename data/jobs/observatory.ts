#!/usr/bin/env node
/**
 * Publish a model's result for the Observatory: check that it passed its test, add
 * pictures, and store it as one file. Reads the listening tables only; writes to the
 * "observatory" storage bucket. A result that failed is not stored, so the last good one stays.
 *
 * First, in analytics/models:  python -m observatory.obsession.obsession_analysis result.json  (or musical_universe.musical_universe, forecast.wrapped_forecast, listening_states.listening_states)
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/observatory.ts --file=result.json [--local=folder]
 *   --local   keep the file in a folder instead: for a preview, nothing is uploaded
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { EraMeta } from '@/analytics/site/eras/types'
import { META_FILE, readFile } from '@/analytics/site/eras/store'
import { genrePeriods, monthFile, sessionMonths, sessionYears, yearFile, type DraftSession } from '@/analytics/site/observatory/behaviour'
import { keepForecasts, KINDS, outcomeFileOf, YEARS_FILE, packFile, yearFileOf, isMonthEnd, isOpen, type ForecastArchive, type ForecastYear, type Names, type Outcome } from '@/analytics/site/observatory/forecast'
import { publishable, type Envelope, type ForecastSnapshot, type Results } from '@/analytics/site/observatory/schemas'
import { keepSnapshots, SNAPSHOTS_FILE } from '@/analytics/site/observatory/snapshots'
import { BUCKET, fileOf, LIVE } from '@/analytics/site/observatory/store'
import { addPictures, type Pictured } from '@/data/artwork/finder'
import { readJson, writeJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const LOCAL = args.local as string | undefined
type Result = NonNullable<Results[(typeof LIVE)[number]]>

/** Everything in a result that wants a picture. */
function pictured(r: Result): Pictured[] {
  if (r.feature === 'obsession_analysis') return (r as Envelope<'obsession_analysis'>).result.episodes
  if (r.feature === 'listening_states') {
    const picture = (type: 'artist' | 'album', x: { name: string; image_url: string | null }, artist: string): Pictured => ({
      entity_type: type, entity_id: `${artist}|${x.name}`, name: x.name, artist_name: artist,
      get image_url() { return x.image_url }, set image_url(url) { x.image_url = url ?? null },
    })
    return (r as Envelope<'listening_states'>).result.periods.flatMap(p => p.music).flatMap(m => [...m.artists.map(a => picture('artist', a, a.name)), ...m.albums.map(a => picture('album', a, a.artist_name))])
  }
  const artists: Array<{ artist_id: string; name: string; image_url: string | null }> = r.feature === 'wrapped_forecast'
    ? (r as Envelope<'wrapped_forecast'>).result.number_one : (r as Envelope<'musical_universe'>).result.artists
  return artists.map(a => ({
    entity_type: 'artist', entity_id: a.artist_id, name: a.name, artist_name: a.name,
    get image_url() { return a.image_url }, set image_url(url) { a.image_url = url ?? null },
  }))
}

const COVERS_FILE = 'sessions/covers.json'
/** New searches for a cover in one run. The rest wait for the next one. */
const SEARCHES = 400

/** Listening States: genres are worked out from its sessions, which are then stored on their own, a year and a month to a file. */
async function addSessions(db: ReturnType<typeof createServerClient>, e: Envelope<'listening_states'> & { sessions?: DraftSession[] }, read: <T>(name: string) => Promise<T | null>, write: (name: string, value: unknown) => Promise<void>) {
  const { sessions } = e
  if (!sessions?.length) throw new Error('Not published: the result came without its sessions')
  const meta = await readFile<EraMeta>(db, META_FILE)
  e.result.genres = genrePeriods(sessions, meta)

  const albums = new Map<string, Pictured & { plays: number }>(), id = (artist: string, album: string) => `${artist}|${album}`
  for (const t of sessions.flatMap(x => x.tracks)) {
    if (!t.album) continue
    const k = id(t.artist, t.album), a = albums.get(k) ?? albums.set(k, { entity_type: 'album', entity_id: k, name: t.album, artist_name: t.artist, plays: 0 }).get(k)!
    a.plays++
  }
  // A cover searched for in vain is remembered too, as null
  const known = await read<Record<string, string | null>>(COVERS_FILE) ?? {}
  const all = [...albums.values()]
  await addPictures(db, all, all.map(a => ({ ...a, image_url: known[a.entity_id] })), false)
  const wanted = all.filter(a => !a.image_url && !(a.entity_id in known)).sort((a, b) => b.plays - a.plays).slice(0, SEARCHES)
  if (wanted.length) await addPictures(db, wanted)
  for (const a of wanted) known[a.entity_id] = a.image_url ?? null
  await write(COVERS_FILE, known)

  for (const y of sessionYears(sessions)) await write(yearFile(y.year), y)
  for (const m of sessionMonths(sessions, (artist, album) => albums.get(id(artist, album))?.image_url ?? null)) await write(monthFile(m.month), m)
  const plays = all.reduce((s, a) => s + a.plays, 0), covered = all.reduce((s, a) => s + (a.image_url ? a.plays : 0), 0)
  console.log(`${sessions.length} sessions; ${Math.round(covered / plays * 100)}% of the plays from an album have a cover, ${wanted.length} searched for`)
  delete e.sessions
}

/** The pictures of everyone with a name. A song's cover is that of its album. */
const portraits = (names: Names): Pictured[] => KINDS.flatMap(kind => Object.entries(names[kind]).map(([id, x]): Pictured => ({
  entity_type: kind === 'artists' ? 'artist' : kind === 'albums' ? 'album' : 'track', entity_id: id, name: x.name, artist_name: x.artist_name ?? x.name,
  get image_url() { return x.image_url }, set image_url(url) { x.image_url = url ?? null },
})))

/** What happened is not a forecast: it is measured again on every run. */
async function addOutcomes(outcomes: Outcome[], read: <T>(name: string) => Promise<T | null>, write: (name: string, value: unknown) => Promise<void>) {
  for (const o of outcomes) await write(outcomeFileOf(o.year), o)
  await write(YEARS_FILE, [...new Set([...await read<number[]>(YEARS_FILE) ?? [], ...outcomes.map(o => o.year)])].sort())
}

/** The Forecast pages: earlier forecasts, the simulated years and what happened. A forecast that is stored is never replaced. */
async function addForecasts(db: ReturnType<typeof createServerClient>, archive: ForecastArchive, read: <T>(name: string) => Promise<T | null>, write: (name: string, value: unknown) => Promise<void>) {
  const { years, outcomes, packs } = archive, newest = packs.at(-1)?.as_of
  const merged = await Promise.all(years.map(async y => keepForecasts(await read<ForecastYear>(yearFileOf(y.year)), y)))
  const items = [...merged.map(m => m.year), ...outcomes].flatMap(x => portraits(x.names))
  await addPictures(db, items, items.map(x => ({ ...x, image_url: x.image_url })))
  // The simulated years go first: a summary that is stored would keep them from being stored later
  const added = new Set(merged.flatMap(m => m.added))
  for (const p of packs) for (const what of ['futures', 'scenario'] as const) {
    if (!p[what]) continue
    if (added.has(p.as_of) && isMonthEnd(p.as_of)) await write(packFile(what, p.as_of), p[what])
    if (p.as_of === newest) await write(packFile(what, 'current'), p[what])
  }
  for (const m of merged) await write(yearFileOf(m.year.year), m.year)
  await addOutcomes(outcomes, read, write)
  console.log(`${added.size} forecasts added to the archive, ${items.filter(x => !x.image_url).length} names without a picture`)
}

async function main() {
  const result = JSON.parse(readFileSync(args.file, 'utf8')) as Result
  const FEATURE = LIVE.find(f => f === result.feature)
  if (!FEATURE) throw new Error(`Not published: "${result.feature}" is not a model the site shows`)
  if (!LOCAL && !publishable(FEATURE, result)) {
    throw new Error(`Not published, the last good result stays: ${result.validation?.checks.filter(c => !c.passed).map(c => `${c.name} ${c.value}, needs ${c.required}`).join('; ') || 'the result has the wrong shape'}`)
  }

  const db = createServerClient(), items = pictured(result)
  const read = async <T>(name: string): Promise<T | null> => {
    if (!LOCAL) return readJson<T>(db, BUCKET, name)
    return existsSync(join(LOCAL, name)) ? JSON.parse(readFileSync(join(LOCAL, name), 'utf8')) as T : null
  }
  const write = async (name: string, value: unknown) => {
    if (!LOCAL) return writeJson(db, BUCKET, name, value)
    mkdirSync(dirname(join(LOCAL, name)), { recursive: true })
    writeFileSync(join(LOCAL, name), JSON.stringify(value), { mode: 0o600 })
  }
  const before = await read<Result>(fileOf(FEATURE))
  if (result.feature === 'listening_states') await addSessions(db, result as Envelope<'listening_states'> & { sessions?: DraftSession[] }, read, write)
  await addPictures(db, items, before ? pictured(before) : undefined)

  if (result.feature === 'wrapped_forecast') {
    const draft = result as Envelope<'wrapped_forecast'> & { archive?: ForecastArchive }
    if (!draft.archive) throw new Error('Not published: the forecast came without its archive')
    const { result: { year } } = draft
    if (!isOpen(year, draft.data_end)) {
      // January: the year before gets its ending, and the new one waits. The run of February works January out again
      const over = draft.archive.outcomes.filter(o => o.year < year)
      await addPictures(db, over.flatMap(o => portraits(o.names)))
      await addOutcomes(over, read, write)
      console.log(`The forecast of ${year} opens on 1 February: only the end of the year before was stored`)
      return
    }
    await addForecasts(db, draft.archive, read, write)
    delete draft.archive
    const forecast = (result as Envelope<'wrapped_forecast'>).result
    const kept = keepSnapshots(await read<ForecastSnapshot[]>(SNAPSHOTS_FILE) ?? [], forecast.snapshots)
    forecast.snapshots = kept.shown
    await write(SNAPSHOTS_FILE, kept.saved)
  }
  await write(fileOf(FEATURE), result)
  const missing = items.filter(e => !e.image_url).length
  console.log(`${FEATURE}: ${items.length} pictured items ${LOCAL ? 'kept locally' : 'published'}, ${missing} without a picture`)
}

main().catch(err => { console.error(err); process.exit(1) })
