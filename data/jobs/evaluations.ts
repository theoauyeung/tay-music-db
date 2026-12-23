#!/usr/bin/env node
/**
 * Publish the figures behind the Results on /methodology. Writes one file to the private
 * "observatory" storage bucket and touches nothing else.
 *
 * First, in analytics/models:  python evaluate.py evaluations.json
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/evaluations.ts --file=evaluations.json
 * To preview instead, start the site with OBSERVATORY_LOCAL set to the folder that holds the file.
 */
import { readFileSync } from 'fs'
import { EVALUATIONS_FILE, readable } from '@/analytics/site/observatory/evaluations'
import { BUCKET } from '@/analytics/site/observatory/store'
import { writeJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))

async function main() {
  const evaluations = readable(JSON.parse(readFileSync(args.file, 'utf8')))
  if (!evaluations) throw new Error('Not published, the last good file stays: a part is missing')
  await writeJson(createServerClient(), BUCKET, EVALUATIONS_FILE, evaluations)
  console.log('Evaluations published')
}

main().catch(err => { console.error(err); process.exit(1) })
