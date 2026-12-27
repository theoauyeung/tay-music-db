import { NextResponse } from 'next/server'
import { denyUnlessOwner } from '@/app/owner'
import { readSpotify, Unreadable } from '@/data/hundred/playlist'

/** The songs of a public Spotify playlist, as lines to be matched. */
export async function POST(req: Request) {
  const no = await denyUnlessOwner(req)
  if (no) return no
  const id = (await req.json().catch(() => null))?.id
  if (typeof id !== 'string' || !/^[A-Za-z0-9]{22}$/.test(id)) return NextResponse.json({ error: 'This is not a link to a Spotify playlist.' }, { status: 400 })
  try { return NextResponse.json(await readSpotify('playlist', id), { headers: { 'Cache-Control': 'no-store' } }) }
  catch (e) {
    if (e instanceof Unreadable) return NextResponse.json({ error: e.message }, { status: 422 })
    throw e
  }
}
