#!/usr/bin/env node
/**
 * Publish a model's result for the Observatory: check that it passed its test, add
 * pictures, and store it as one file. Reads the listening tables only; writes to the
 * "observatory" storage bucket. A result that failed is not stored, so the last good one stays.
 *
 * First, in analytics/models:  python -m observatory.obsession_analysis result.json  (or musical_universe)
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/observatory.ts --file=result.json [--local=folder]
 *   --local   keep the file in a folder instead: for a preview, nothing is uploaded
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { publishable, type Envelope, type Results } from '@/analytics/site/observatory/schemas'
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
  return (r as Envelope<'musical_universe'>).result.artists.map(a => ({
    entity_type: 'artist', entity_id: a.artist_id, name: a.name, artist_name: a.name,
    get image_url() { return a.image_url }, set image_url(url) { a.image_url = url ?? null },
  }))
}

async function main() {
  const result = JSON.parse(readFileSync(args.file, 'utf8')) as Result
  const FEATURE = LIVE.find(f => f === result.feature)
  if (!FEATURE) throw new Error(`Not published: "${result.feature}" is not a model the site shows`)
  if (!LOCAL && !publishable(FEATURE, result)) {
    throw new Error(`Not published, the last good result stays: ${result.validation?.checks.filter(c => !c.passed).map(c => `${c.name} ${c.value}, needs ${c.required}`).join('; ') || 'the result has the wrong shape'}`)
  }

  const db = createServerClient(), items = pictured(result)
  const target = LOCAL && join(LOCAL, fileOf(FEATURE))
  const before = target ? (existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) as Result : null) : await readJson<Result>(db, BUCKET, fileOf(FEATURE))
  await addPictures(db, items, before ? pictured(before) : undefined)

  if (target) {
    mkdirSync(LOCAL!, { recursive: true })
    writeFileSync(target, JSON.stringify(result), { mode: 0o600 })
  } else await writeJson(db, BUCKET, fileOf(FEATURE), result)
  const missing = items.filter(e => !e.image_url).length
  console.log(`${FEATURE}: ${items.length} pictured items ${LOCAL ? 'kept locally' : 'published'}, ${missing} without a picture`)
}

main().catch(err => { console.error(err); process.exit(1) })
