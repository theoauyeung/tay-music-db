import { unstable_cache } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { ROTATION_BUCKET, ROTATION_FILE, rotationIn, type RotationFile } from '@/analytics/site/rotation-entries'
import { readJson } from '@/data/database/json-files'
import { createServerClient } from '@/data/database/server'

const saved = unstable_cache(async () => {
  const file = await readJson<RotationFile>(createServerClient(), ROTATION_BUCKET, ROTATION_FILE)
  if (!file) throw new Error('No rotation entries have been saved yet') // an error is not cached
  return file
}, ['rotation-entries-v2'], { revalidate: 3600 })

/** ROTATION_LOCAL=folder: a file made with `rotation-entries.ts --local`, before anything is uploaded. */
async function load(): Promise<RotationFile> {
  const folder = process.env.ROTATION_LOCAL
  if (!folder) return saved()
  const { readFile } = await import('node:fs/promises')
  return JSON.parse(await readFile(`${folder}/${ROTATION_FILE}`, 'utf8'))
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** What entered rotation between two local days: /api/rotation?from=2026-12-14&to=2026-12-20&unit=week */
export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get('from') ?? '', to = req.nextUrl.searchParams.get('to') ?? ''
  const unit = req.nextUrl.searchParams.get('unit') === 'week' ? 'week' : 'month'
  if (!DAY.test(from) || !DAY.test(to)) return NextResponse.json({ error: 'from and to must be YYYY-MM-DD' }, { status: 400 })
  try {
    return NextResponse.json(rotationIn(await load(), from, to, unit), { headers: { 'Cache-Control': 's-maxage=3600' } })
  } catch (err) {
    console.error('Rotation could not be read', err)
    return NextResponse.json({ error: 'Rotation could not be loaded' }, { status: 503 })
  }
}
