#!/usr/bin/env node
/**
 * Publish a model's result for the Observatory: check that it passed its test, add
 * pictures, and store it as one file. Reads the listening tables only; writes to the
 * "observatory" storage bucket. A result that failed is not stored, so the last good one stays.
 *
 * First, in analytics/models:  python -m observatory.obsession_analysis result.json
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/observatory.ts --file=result.json [--local=folder]
 *   --local   keep the file in a folder instead: for a preview, nothing is uploaded
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { publishable, type Envelope } from '@/analytics/site/observatory/schemas'
import { BUCKET, fileOf } from '@/analytics/site/observatory/store'
import { addPictures } from '@/data/artwork/finder'
import { readJson, writeJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const LOCAL = args.local as string | undefined
const FEATURE = 'obsession_analysis'
type Result = Envelope<typeof FEATURE>

async function main() {
  const result = JSON.parse(readFileSync(args.file, 'utf8')) as Result
  if (!LOCAL && !publishable(FEATURE, result)) {
    throw new Error(`Not published, the last good result stays: ${result.validation?.checks.filter(c => !c.passed).map(c => `${c.name} ${c.value}, needs ${c.required}`).join('; ') || 'the result has the wrong shape'}`)
  }

  const db = createServerClient()
  const target = LOCAL && join(LOCAL, fileOf(FEATURE))
  const before = target ? (existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) as Result : null) : await readJson<Result>(db, BUCKET, fileOf(FEATURE))
  await addPictures(db, result.result.episodes, before?.result.episodes)

  if (target) {
    mkdirSync(LOCAL!, { recursive: true })
    writeFileSync(target, JSON.stringify(result), { mode: 0o600 })
  } else await writeJson(db, BUCKET, fileOf(FEATURE), result)
  const missing = result.result.episodes.filter(e => !e.image_url).length
  console.log(`${result.result.episodes.length} obsessions ${LOCAL ? 'kept locally' : 'published'}, ${missing} without a picture`)
}

main().catch(err => { console.error(err); process.exit(1) })
