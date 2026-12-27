import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeStorage } from '@/data/tests/fake-storage'

const db = vi.hoisted(() => ({ now: null as unknown as FakeStorage }))
vi.mock('@/data/database/server', () => ({ createServerClient: () => db.now }))
vi.mock('next/server', async load => ({ ...await load<typeof import('next/server')>(), after: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { revalidatePath } from 'next/cache'
import { About } from '@/app/about/About'
import { begin, reduce, sameList, type Change } from '@/app/about/edit/history'
import * as collection from '@/app/api/about/collection/route'
import * as login from '@/app/api/about/login/route'
import * as match from '@/app/api/about/match/route'
import * as playlist from '@/app/api/about/playlist/route'
import * as search from '@/app/api/about/search/route'
import { TRIES } from '@/app/owner'
import { toEntries, type Draft, type Song } from '@/data/hundred/collection'

const PASSWORD = 'a long test phrase'
const song = (title: string): Song => ({ title, artist: 'Someone', album: 'Album', image: null, recording_mbid: null, spotify_track_id: null, source: 'archive' })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const draft = (n: number): Draft => ({ ...song(`Song ${n}`), id: id(n), note: null })
const req = (path: string, o: { method?: string; body?: unknown; cookie?: string; origin?: string | null; ip?: string } = {}) => new Request(`http://site.test/api/about/${path}`, {
  method: o.method ?? (o.body === undefined ? 'GET' : 'POST'), body: o.body === undefined ? undefined : JSON.stringify(o.body),
  headers: { host: 'site.test', ...(o.origin !== null && { origin: o.origin ?? 'http://site.test' }), ...(o.cookie && { cookie: o.cookie }), 'x-real-ip': o.ip ?? '1.1.1.1' },
})
const enter = async (password = PASSWORD, ip?: string) => login.POST(req('login', { body: { password }, ip }))
const cookieIn = (res: Response) => res.headers.get('set-cookie')!.split(';')[0]

beforeEach(() => {
  db.now = new FakeStorage()
  vi.stubEnv('OWNER_PASSWORD', PASSWORD)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service')
})
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.clearAllMocks() })

const guarded: Array<[string, (cookie?: string, origin?: string | null) => Promise<Response>]> = [
  ['publishing', (cookie, origin) => collection.POST(req('collection', { body: { base: 0, entries: [draft(1)] }, cookie, origin }))],
  ['matching', (cookie, origin) => match.POST(req('match', { body: { lines: [] }, cookie, origin }))],
  ['a playlist', (cookie, origin) => playlist.POST(req('playlist', { body: { id: 'x' }, cookie, origin }))],
  ['searching', cookie => search.GET(req('search?q=x', { cookie }))],
  ['the versions', cookie => collection.GET(req('collection', { cookie }))],
]

describe('the login', () => {
  it.each(guarded)('guards %s', async (_, call) => {
    expect((await call()).status).toBe(401)
    expect((await call('tay-owner=9999999999999.x.forged')).status).toBe(401)
    const cookie = cookieIn(await enter())
    expect([200, 400]).toContain((await call(cookie)).status)
    db.now.down = true // when in doubt, no
    expect((await call(cookie)).status).toBe(503)
    db.now.down = false
    vi.stubEnv('OWNER_PASSWORD', '')
    expect((await call(cookie)).status).toBe(503)
  })
  it.each(guarded.slice(0, 3))('takes no request from another site for %s', async (_, call) => {
    const cookie = cookieIn(await enter())
    expect((await call(cookie, 'http://evil.test')).status).toBe(403)
    expect((await call(cookie, null)).status).toBe(403)
  })
  it('gives a cookie scripts cannot read, only for the right password', async () => {
    const wrong = await enter('something else')
    expect([wrong.status, wrong.headers.get('set-cookie')]).toEqual([401, null])
    vi.stubEnv('NODE_ENV', 'production')
    const right = (await enter()).headers.get('set-cookie')!
    for (const part of [/HttpOnly/i, /Secure/i, /SameSite=strict/i, /Max-Age=1209600/i]) expect(right).toMatch(part)
    expect(right).not.toContain(PASSWORD)
  })
  it('does not accept a short password as set up', async () => {
    vi.stubEnv('OWNER_PASSWORD', 'short')
    expect((await enter('short')).status).toBe(503)
  })
  it('ends after two weeks, on logging out, and when the password changes', async () => {
    const versions = (cookie: string) => collection.GET(req('collection', { cookie })).then(r => r.status)
    const a = cookieIn(await enter()), b = cookieIn(await enter())
    await login.DELETE(req('login', { method: 'DELETE', cookie: a }))
    expect([await versions(a), await versions(b)]).toEqual([401, 200])
    vi.useFakeTimers({ now: Date.now() + 15 * 86_400_000 })
    expect(await versions(b)).toBe(401)
    vi.useRealTimers()
    vi.stubEnv('OWNER_PASSWORD', 'another long phrase')
    expect(await versions(b)).toBe(401)
  })
  it('stops guessing, also many guesses at once, and lets others and later tries through', async () => {
    const guesses = await Promise.all(Array.from({ length: 12 }, () => enter('a wrong guess')))
    expect(guesses.filter(r => r.status === 401)).toHaveLength(TRIES)
    expect(guesses.filter(r => r.status === 429)).toHaveLength(12 - TRIES)
    expect((await enter()).status).toBe(429) // the right one has to wait as well
    expect((await enter(PASSWORD, '2.2.2.2')).status).toBe(200)
    expect([...db.now.files.keys()].join()).not.toContain('1.1.1.1')
    vi.useFakeTimers({ now: Date.now() + 16 * 60_000 })
    expect((await enter()).status).toBe(200)
    expect([...db.now.files.keys()].filter(k => k.includes('/tries/'))).toEqual([])
  })
})

describe('publishing', () => {
  it('saves the whole list, renews the page, and refuses an outdated or invalid one', async () => {
    const cookie = cookieIn(await enter()), send = (base: unknown, entries: unknown) => collection.POST(req('collection', { body: { base, entries }, cookie }))
    expect((await send(0, [draft(1), draft(2)])).status).toBe(200)
    expect(revalidatePath).toHaveBeenCalledWith('/about')
    expect((await send(0, [draft(3)])).status).toBe(409)
    expect((await send(1, [draft(1), { ...draft(2), title: 'Song 1' }])).status).toBe(400)
    expect(revalidatePath).toHaveBeenCalledTimes(1)
    expect((await (await send(1, [draft(2)])).json()).version).toBe(2)
    expect((await (await collection.GET(req('collection?version=1', { cookie }))).json()).entries).toHaveLength(2)
  })
})

describe('editing', () => {
  const start = begin([1, 2, 3, 4, 5].map(draft)), titles = (l: Draft[]) => l.map(e => e.title.slice(5)).join('')
  const run = (...changes: Change[]) => changes.reduce(reduce, start)
  it('moves, removes and adds, and renumbers by place', () => {
    expect(titles(run({ do: 'move', id: id(4), to: 1 }).list)).toBe('41235')
    expect(titles(run({ do: 'move', id: id(2), to: 5 }).list)).toBe('13452')
    expect(titles(run({ do: 'move', id: id(2), to: 999 }).list)).toBe('13452')
    expect(titles(run({ do: 'remove', id: id(1) }, { do: 'add', songs: [song('Song 6'), song('Song 3')], ids: [id(6), id(7)] }).list)).toBe('23456')
  })
  it('undoes and redoes, with a note as one step', () => {
    const h = run({ do: 'note', id: id(1), note: 'a' }, { do: 'note', id: id(1), note: 'ab' }, { do: 'remove', id: id(2) })
    expect(h.past).toHaveLength(2)
    const back = reduce(h, { do: 'undo' })
    expect([titles(back.list), back.list[0].note]).toEqual(['12345', 'ab'])
    expect(sameList(reduce(back, { do: 'undo' }).list, start.list)).toBe(true)
    expect(titles(reduce(back, { do: 'redo' }).list)).toBe('1345')
  })
  it('makes no step of a change that changes nothing', () => {
    expect(run({ do: 'move', id: id(1), to: 1 })).toBe(start)
    expect(run({ do: 'add', songs: [song('Song 1')], ids: [id(9)] })).toBe(start)
  })
  it('keeps place and note when a song is swapped for another version, but takes no double', () => {
    const h = run({ do: 'note', id: id(2), note: 'why' }, { do: 'replace', id: id(2), song: { ...song('Song 2'), album: 'Live' } })
    expect(h.list[1]).toMatchObject({ id: id(2), album: 'Live', note: 'why' })
    expect(reduce(h, { do: 'replace', id: id(2), song: song('Song 1') }).list).toBe(h.list)
  })
})

describe('the page', () => {
  it('shows an arrow only for songs with a note, and never the word undefined', () => {
    const entries = toEntries([draft(1), { ...draft(2), note: 'Because <b>.' }], [], 'x')
    const html = renderToStaticMarkup(<About collection={{ version: 1, published_at: '2026-12-28T02:00:00Z', entries }} />)
    expect(html.match(/<details/g)).toHaveLength(1)
    expect(html).toContain('Because &lt;b&gt;.')
    expect(html).toContain('Last updated 27 December 2026')
    expect(html).not.toContain('undefined')
  })
  it('is empty before the first publication, without a date', () => {
    const html = renderToStaticMarkup(<About collection={null} />)
    expect(html).toContain('The definitive hundred.')
    expect(html).not.toContain('Last updated')
  })
})
