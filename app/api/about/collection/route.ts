import { after, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { denyUnlessOwner } from '@/app/owner'
import { createServerClient } from '@/data/database/server'
import { Refused, toEntries, type Collection } from '@/data/hundred/collection'
import { fillYears } from '@/data/hundred/years'
import { Conflict, current, publish, readVersion, versions } from '@/data/hundred/store'

/** Time for the release years of new songs, looked up once the answer is on its way. */
export const maxDuration = 60

const answer = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** The published versions, or one of them with `?version=`. */
export async function GET(req: Request) {
  const no = await denyUnlessOwner(req)
  if (no) return no
  const asked = new URL(req.url).searchParams.get('version')
  const db = createServerClient()
  if (asked === null) return answer({ versions: await versions(db) })
  const found = /^\d{1,6}$/.test(asked) ? await readVersion(db, Number(asked)) : null
  return found ? answer(found) : answer({ error: 'There is no such version.' }, 404)
}

/** Publish the whole list at once. `base`: the version the editing started from. */
export async function POST(req: Request) {
  const no = await denyUnlessOwner(req)
  if (no) return no
  const body = await req.json().catch(() => null)
  const db = createServerClient(), now = new Date().toISOString()
  try {
    const before = await current(db)
    if (body?.base !== (before?.version ?? 0)) throw new Conflict('Someone published another version')
    const next: Collection = { version: (before?.version ?? 0) + 1, published_at: now, entries: toEntries(body.entries, before?.entries ?? [], now) }
    await publish(db, next)
    revalidatePath('/about')
    after(async () => {
      try { if ((await fillYears(db, next.entries, 25_000)).found) revalidatePath('/about') }
      catch (e) { console.error('Looking up release years failed', e) } // the daily job tries again
    })
    return answer(next)
  } catch (e) {
    if (e instanceof Refused) return answer({ error: e.message }, 400)
    if (e instanceof Conflict) return answer({ error: 'The list was published from another window in the meantime.' }, 409)
    console.error('Publishing the hundred failed', e)
    return answer({ error: 'Publishing did not work, and the public list is unchanged. Please try again.' }, 502)
  }
}
