#!/usr/bin/env node
/**
 * Publish when songs and artists entered rotation, with pictures, as one private file.
 * The weekly and monthly pages read it. The listening tables are only read.
 *
 * First, in analytics/models:  python rotation.py entries.json
 * Then: npx tsx --tsconfig tsconfig.workers.json data/jobs/rotation-entries.ts --file=entries.json [--local=folder]
 *   --local   keep the file in a folder instead: for a preview, nothing is uploaded
 */
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { ROTATION_BUCKET, ROTATION_FILE, type RotationFile } from '@/analytics/site/rotation-entries'
import { addPictures } from '@/data/artwork/finder'
import { readJson, writeJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))

async function main() {
  const file = JSON.parse(readFileSync(args.file, 'utf8')) as RotationFile
  if (file.version !== 1 || !Array.isArray(file.entries)) throw new Error('Not a file made by rotation.py')
  const db = createServerClient()
  const before = await readJson<RotationFile>(db, ROTATION_BUCKET, ROTATION_FILE).catch(() => null) // only saves searches
  await addPictures(db, file.entries, before?.entries)
  if (args.local) {
    mkdirSync(args.local, { recursive: true })
    writeFileSync(join(args.local, ROTATION_FILE), JSON.stringify(file), { mode: 0o600 })
  } else await writeJson(db, ROTATION_BUCKET, ROTATION_FILE, file)
  console.log(`${file.entries.length} entries ${args.local ? 'kept locally' : 'published'}, ${file.entries.filter(e => !e.image_url).length} without a picture`)
}

main().catch(err => { console.error(err); process.exit(1) })
