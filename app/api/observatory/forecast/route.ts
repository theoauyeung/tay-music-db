import { NextRequest, NextResponse } from 'next/server'
import { readForecastYear, readPack } from '@/analytics/site/observatory/store'

/** ?year=2026: all its forecasts. ?futures= or ?scenario=, with 2026-06-30 or "current": the simulated years of one forecast. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams, year = q.get('year'), what = q.has('futures') ? 'futures' : 'scenario', date = q.get(what)
  if (year ? !/^\d{4}$/.test(year) : !/^(current|\d{4}-\d{2}-\d{2})$/.test(date ?? '')) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    const found = year ? await readForecastYear(year) : await readPack(what, date!)
    if (!found) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(found, { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } })
  } catch (err) {
    console.error('The forecast archive could not be read', err)
    return NextResponse.json({ error: 'The forecast archive could not be read' }, { status: 500 })
  }
}
