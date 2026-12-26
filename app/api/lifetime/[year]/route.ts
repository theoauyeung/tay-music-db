import { NextRequest, NextResponse } from 'next/server'
import { searchArchive } from '@/analytics/site/lifetime/search'
import { archiveFor } from '@/app/lifetime/load'

/** Search every artist or song of one published edition. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ year: string }> }) {
  const { year } = await params
  const kind = req.nextUrl.searchParams.get('kind'), q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 80)
  if (!/^\d{4}$/.test(year) || (kind !== 'artists' && kind !== 'songs')) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  try {
    const archive = await archiveFor(Number(year))
    if (!archive) return NextResponse.json({ error: 'No such edition' }, { status: 404 })
    return NextResponse.json(searchArchive(archive, kind, q), { headers: { 'Cache-Control': 's-maxage=3600, stale-while-revalidate=86400' } })
  } catch (err) {
    console.error('Lifetime search failed', err)
    return NextResponse.json({ error: 'The archive could not be read' }, { status: 500 })
  }
}
