/**
 * The owner's session, for editing the hundred. The password is OWNER_PASSWORD, known to the
 * server only. After it is given once, the browser holds a signed cookie that scripts cannot
 * read; it ends after two weeks, on logging out, or when the password changes.
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'
import { createServerClient } from '@/data/database/server'
import { readJson, writeJson } from '@/data/database/json-files'
import { bucket, isTaken } from '@/data/hundred/store'

export const COOKIE = 'tay-owner'
const DAYS = 14, SHORTEST = 12
/** Wrong passwords allowed in a quarter of an hour: from one address, and from everywhere together. */
export const TRIES = 5, TRIES_ALL = 100
const WINDOW = 15 * 60_000

const sha = (s: string) => createHash('sha256').update(s).digest()
const same = (a: string, b: string) => timingSafeEqual(sha(a), sha(b))

/** The password, and a signing key that changes with it. Null when it is missing or too short to be safe. */
function secrets(): { password: string; key: string } | null {
  const password = process.env.OWNER_PASSWORD, service = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!password || password.length < SHORTEST || !service) return null
  return { password, key: createHmac('sha256', service).update(`owner-session:${password}`).digest('hex') }
}
export const isConfigured = () => secrets() !== null
const sign = (key: string, text: string) => createHmac('sha256', key).update(text).digest('base64url')

/** The session number in a cookie, if this server signed it and it has not expired. */
function sessionIn(token: string | undefined, now = Date.now()): string | null {
  const s = secrets(), [until, id, signature, ...more] = (token ?? '').split('.')
  if (!s || !until || !id || !signature || more.length || !same(signature, sign(s.key, `${until}.${id}`))) return null
  return Number(until) > now ? id : null
}
const endedFile = (id: string) => `ended/${id}.json`

/** Whether a cookie belongs to a session that is still open. Throws when storage does not answer, so doubt never lets anyone in. */
export async function isOwner(token: string | undefined): Promise<boolean> {
  const id = sessionIn(token)
  return id !== null && await readJson(createServerClient(), bucket(), endedFile(id)) === null
}

export const cookieOf = (req: Request) => req.headers.get('cookie')?.split(/;\s*/).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
const refuse = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } })

/** A change must come from a page of this site: another site cannot use the owner's cookie. */
export function denyOtherSites(req: Request): NextResponse | null {
  if (req.method === 'GET') return null
  let from: string | null = null
  try { from = new URL(req.headers.get('origin') ?? '').host } catch { /* none given */ }
  return from && from === req.headers.get('host') ? null : refuse(403, 'This request did not come from the site.')
}

/** Guard for every editing endpoint: the response to send when the request may not proceed, or null. */
export async function denyUnlessOwner(req: Request): Promise<NextResponse | null> {
  if (!isConfigured()) return refuse(503, 'OWNER_PASSWORD is not set up.')
  const other = denyOtherSites(req)
  if (other) return other
  try { return await isOwner(cookieOf(req)) ? null : refuse(401, 'Please log in again.') }
  catch { return refuse(503, 'The login could not be checked. Please try again.') }
}

function setCookie(res: NextResponse, value: string, maxAge: number) {
  res.cookies.set(COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge })
  res.headers.set('Cache-Control', 'no-store')
  return res
}

/**
 * Take one of the numbered tries of this quarter of an hour. Storage gives each number out once,
 * so many guesses at the same moment cannot share one, on however many servers they land.
 */
async function takeTry(who: string, now: number): Promise<string | null> {
  const db = createServerClient(), folder = `tries/${Math.floor(now / WINDOW)}`
  const { data, error } = await db.storage.from(bucket()).list(folder, { limit: 1000 })
  if (error && !/not found/i.test(error.message)) throw new Error(error.message)
  const names = (data ?? []).map(f => f.name)
  if (names.length >= TRIES_ALL) return null
  for (let n = 1; n <= TRIES; n++) {
    const name = `${who}-${n}.json`
    if (names.includes(name)) continue
    try { await writeJson(db, bucket(), `${folder}/${name}`, {}, false); return `${folder}/${name}` }
    catch (e) { if (!isTaken(e)) throw e }
  }
  return null
}

/** Tries from before this quarter of an hour are of no use any more. */
async function clearTries(now: number) {
  const store = createServerClient().storage.from(bucket())
  const { data } = await store.list('tries', { limit: 100 })
  for (const f of (data ?? []).filter(f => f.name !== String(Math.floor(now / WINDOW)))) {
    const { data: old } = await store.list(`tries/${f.name}`, { limit: 1000 })
    if (old?.length) await store.remove(old.map(x => `tries/${f.name}/${x.name}`))
  }
}

export async function logIn(req: Request, given: unknown, now = Date.now()): Promise<NextResponse> {
  const s = secrets()
  if (!s) return refuse(503, `Set OWNER_PASSWORD to at least ${SHORTEST} characters first.`)
  // The address is only kept as a code that cannot be turned back
  const address = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown'
  let taken: string | null
  try { taken = await takeTry(sign(s.key, address).slice(0, 24), now) }
  catch { return refuse(503, 'The login is not available right now. Please try again.') }
  if (!taken) {
    const res = refuse(429, 'Too many attempts. Please wait 15 minutes.')
    res.headers.set('Retry-After', String(Math.ceil((WINDOW - now % WINDOW) / 1000)))
    return res
  }
  if (typeof given !== 'string' || given.length > 500 || !same(given, s.password)) return refuse(401, 'That is not the password.')
  // A right password does not use up a try
  await createServerClient().storage.from(bucket()).remove([taken])
  await clearTries(now).catch(() => {})
  const text = `${now + DAYS * 86_400_000}.${randomUUID()}`
  return setCookie(NextResponse.json({ ok: true }), `${text}.${sign(s.key, text)}`, DAYS * 86_400)
}

/** Ends the session on the server as well, so a copy of the cookie is worthless too. */
export async function logOut(req: Request): Promise<NextResponse> {
  const id = sessionIn(cookieOf(req))
  if (id) await writeJson(createServerClient(), bucket(), endedFile(id), {})
  return setCookie(NextResponse.json({ ok: true }), '', 0)
}
