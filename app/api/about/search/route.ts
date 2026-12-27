import { NextResponse } from 'next/server'
import { denyUnlessOwner } from '@/app/owner'
import { createServerClient } from '@/data/database/server'
import { search } from '@/data/hundred/search'

export async function GET(req: Request) {
  const no = await denyUnlessOwner(req)
  if (no) return no
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 120)
  const songs = q.length < 2 ? [] : await search(createServerClient(), q)
  return NextResponse.json({ songs }, { headers: { 'Cache-Control': 'no-store' } })
}
