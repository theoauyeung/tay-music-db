import { NextRequest, NextResponse } from 'next/server'
import { readSession, readSessionYear } from '@/analytics/site/observatory/store'

/** ?year=2026: every eligible session of a year, one line each. ?id=2026-05-03-1: one session with its tracks. */
export async function GET(req: NextRequest) {
  const year = req.nextUrl.searchParams.get('year'), id = req.nextUrl.searchParams.get('id')
  if (id ? !/^\d{4}-\d{2}-\d{2}-\d{1,2}$/.test(id) : !/^\d{4}$/.test(year ?? '')) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    const found = id ? await readSession(id) : await readSessionYear(year!)
    if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(found, { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } })
  } catch (err) {
    console.error('The sessions could not be read', err)
    return NextResponse.json({ error: 'The sessions could not be read' }, { status: 500 })
  }
}
