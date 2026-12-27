import { NextResponse } from 'next/server'
import { denyUnlessOwner } from '@/app/owner'
import { createServerClient } from '@/data/database/server'
import type { Line } from '@/data/hundred/parse'
import { readSpotify } from '@/data/hundred/playlist'
import { match, type Match } from '@/data/hundred/search'

/** Lines per request, so that none takes long and the catalogues are not asked too fast. */
const MOST_LINES = 5
const short = (v: unknown): v is string => typeof v === 'string' && v.length <= 300
const isLine = (l: Line) => short(l?.text) && Array.isArray(l.parts) && l.parts.length <= 10 && l.parts.every(p => Array.isArray(p) && p.length === 2 && p.every(short))
  && (l.spotify === undefined || /^[A-Za-z0-9]{22}$/.test(l.spotify))

/** Find the songs for a few lines of a pasted list. */
export async function POST(req: Request) {
  const no = await denyUnlessOwner(req)
  if (no) return no
  const lines = (await req.json().catch(() => null))?.lines as Line[]
  if (!Array.isArray(lines) || !lines.length || lines.length > MOST_LINES || !lines.every(isLine)) return NextResponse.json({ error: 'These lines cannot be read.' }, { status: 400 })
  const db = createServerClient()
  const matches = await Promise.all(lines.map(async (line): Promise<Match> => {
    const found = await match(db, line)
    if (found.songs.length || !line.spotify || line.parts.length) return found
    // A bare link to a song that is not in the archive: Spotify knows its name
    const named = await readSpotify('track', line.spotify).catch(() => null)
    return named ? match(db, named.lines[0]) : found
  }))
  return NextResponse.json({ matches }, { headers: { 'Cache-Control': 'no-store' } })
}
