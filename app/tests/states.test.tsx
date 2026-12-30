import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { fileOf } from '@/analytics/site/observatory/store'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { publishable } from '@/analytics/site/observatory/schemas'
import { BehindTheModel } from '@/app/observatory/(studies)/states/BehindTheModel'
import { StatesView } from '@/app/observatory/(studies)/states/StatesView'
import { driftNote, observations, standsOut } from '@/app/observatory/(studies)/states/words'
import { SAMPLE } from '@/app/observatory/preview/sample'

const files = vi.hoisted(() => ({ year: null as unknown, session: null as unknown, broken: false }))
vi.mock('@/analytics/site/observatory/store', async load => ({
  ...await load<object>(),
  readSessionYear: async () => { if (files.broken) throw new Error('down'); return files.year }, readSession: async () => files.session,
}))

const e = SAMPLE.listening_states as Envelope<'listening_states'>, r = e.result
const html = renderToStaticMarkup(<StatesView result={r} />)

describe('the Listening States page', () => {
  it('has its four parts, and nothing that was taken out', () => {
    for (const t of ['My listening fingerprint', 'The anatomy of a session', 'The music behind the behavior', 'The evolution of listening behavior']) expect(html).toContain(t)
    expect(html).not.toMatch(/MOST RECENTLY|current state|behavioral spectrum|Playing whole albums|changes more than|soundtrack|standard deviation/i)
  })

  it('says that weights are neither time nor sessions', () => {
    expect(html).toContain('neither listening time nor numbers of sessions')
  })

  it('copes with an archive that has almost nothing', () => {
    expect(renderToStaticMarkup(<StatesView result={{ ...r, periods: [] }} />)).toContain('no sessions to describe')
    const p = r.periods[0], bare = { ...r, periods: [{ ...p, music: p.music.map(() => ({ artists: [], albums: [] })) }], changes: [], genres: [], quarters: [], months: r.months.slice(0, 1) }
    const small = renderToStaticMarkup(<StatesView result={bare} />)
    for (const t of ['No artist stands out', 'No album stands out', 'Genres are not available']) expect(small).toContain(t)
    expect(small).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('never shows a broken number', () => {
    expect(html).not.toMatch(/NaN|Infinity|undefined/)
  })
})

describe('what the page says', () => {
  it('follows the numbers', () => {
    expect(observations(r, r.periods[2])[1]).toMatch(/Compared with 2029/)
    expect(standsOut([{ feature: 'Album in order', z: 3 }, { feature: 'New songs', z: 0.2 }])).toEqual(['more of an album in a row'])
  })

  it('does not take a calm reference period for evidence', () => {
    expect(driftNote(r)).toContain('not evidence')
    const later = { ...r, definition: { ...r.definition, learned_until: '2030-03-31' } }
    expect(driftNote(later)).not.toContain('not evidence')
    expect(driftNote(later)).toContain('none set off the alarm')
  })

  it('explains the archetypes in plain units', () => {
    const now = renderToStaticMarkup(<BehindTheModel envelope={e} />)
    for (const t of ['Songs I had never played before', '78%', '11×', 'Average']) expect(now).toContain(t)
    expect(now).not.toMatch(/standard deviation|NaN|undefined/)
    const none = { ...r, typical: { ...r.typical, archetypes: r.typical.archetypes.map(() => ({ sessions: 0, values: null })) } }
    expect(renderToStaticMarkup(<BehindTheModel envelope={{ ...e, result: none }} />)).toContain('–')
  })

  it('tells a provisional model from a frozen one, and shows every check', () => {
    const checks = [{ name: 'A', value: 0.967, required: 0.8, passed: true }, { name: 'B', value: 0.1, required: 0.2, passed: false }]
    const now = renderToStaticMarkup(<BehindTheModel envelope={{ ...e, validation: { passed: false, checks } }} />)
    for (const t of ['provisional', '0.97', '0.80', 'Not passed']) expect(now).toContain(t)
    expect(renderToStaticMarkup(<BehindTheModel envelope={{ ...e, result: { ...r, definition: { ...r.definition, provisional: false } } }} />)).toContain('Version 1, frozen')
  })
})

describe('the new format', () => {
  it('is kept apart from the result of the weekly model', () => {
    expect(fileOf('listening_states')).toBe('listening_sessions.json')
    const old = { ...e, simulated: false, schema_version: 1, validation: { passed: true, checks: [] } }
    expect(publishable('listening_states', old)).toBeNull()
    expect(publishable('listening_states', { ...old, schema_version: 2 })).not.toBeNull()
  })
})

describe('looking up sessions', () => {
  const ask = async (q: string) => { const { GET } = await import('@/app/api/observatory/sessions/route'); const { NextRequest } = await import('next/server'); return GET(new NextRequest(`http://x/api/observatory/sessions?${q}`)) }
  it('answers for a year and a session, and refuses anything else', async () => {
    files.year = { year: '2030' }; files.session = null
    expect((await ask('year=2030')).status).toBe(200)
    expect((await ask('id=2030-01-07-1')).status).toBe(404)
    for (const q of ['', 'year=../../x', 'id=../eras', 'year=20301']) expect((await ask(q)).status).toBe(400)
    files.broken = true
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await ask('year=2030')).status).toBe(500)
    quiet.mockRestore()
  })
})
