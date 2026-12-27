import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { LifetimeEdition } from '@/analytics/site/lifetime/types'
import { Masthead } from '@/app/components/Masthead'
import { GENRE_COLORS } from '@/app/eras/colors'
import { entryOf } from '@/app/lifetime/entry'
import { textOn } from '@/app/lifetime/Fingerprint'
import { credited, percent } from '@/app/lifetime/format'
import { Lifetime } from '@/app/lifetime/Lifetime'
import { squarify } from '@/app/lifetime/treemap'

const edition = (year: number, over: Partial<LifetimeEdition> = {}): LifetimeEdition => ({
  version: 1, year, status: 'final', publishedAt: `${year + 1}-01-01T16:00:00Z`, timezone: 'America/Los_Angeles', from: '2023-11-30', to: `${year}-12-31`, earlier: 2,
  plays: 12_345, artistCount: 40, guests: 3, songCount: 90, genreCount: 1, previous: null,
  artists: Array.from({ length: 30 }, (_, i) => ({ key: `a${i}`, rank: i + 1, name: `Artist ${i + 1}`, plays: 100 - i, share: 0.01, image: null })),
  songs: Array.from({ length: 30 }, (_, i) => ({ key: `s${i}`, rank: i + 1, title: `Song ${i + 1} - Remastered`, artist: 'Someone', plays: 50 - i, share: 0.004, image: null })),
  genres: [{ id: 'rock', rank: 1, plays: 12_000, share: 0.97 }, { id: 'unclassified', rank: null, plays: 345, share: 0.03 }], ...over,
})

describe('the lifetime page', () => {
  it('stands right after Yearly in the navigation', () => {
    const html = renderToStaticMarkup(<Masthead current="lifetime" issue="" />)
    expect(html.slice(html.indexOf('<nav')).match(/href="\/(\w+)"/g)!.map(x => x.slice(7, -1))).toEqual(['weekly', 'monthly', 'yearly', 'lifetime', 'eras', 'observatory'])
  })
  it('shows the first edition in order, without minutes or movements', () => {
    const e = edition(2026, { status: 'preliminary', publishedAt: '2026-12-26T02:00:00Z', to: '2026-12-24' }), html = renderToStaticMarkup(<Lifetime edition={e} editions={[entryOf(e)]} />)
    const at = ['Lifetime.', 'The music that has stayed with me.', '12,345', 'The Defining Artists', 'The Permanent Rotation', 'A Musical Fingerprint', 'The Annual Register'].map(t => html.indexOf(t))
    expect(at.every(i => i > 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    for (const t of ['25 December 2026', '30 November 2023 to 24 December 2026', 'on 1 January 2027', 'on 1 January 2028', 'Top 25', 'Search all artists', 'Unclassified']) expect(html).toContain(t)
    for (const t of [/minutes?\b(?!<\/)/i, /No change/, />NEW</, /Artist 11</, /Remastered</]) expect(html).not.toMatch(t)
  })
  it('shows movements and links the editions from the second one on', () => {
    const old = edition(2026), e = edition(2027, { previous: 2026 })
    e.artists = e.artists.map((a, i) => ({ ...a, was: i < 3 ? [3, 2, null][i] : 1 }))
    const html = renderToStaticMarkup(<Lifetime edition={e} editions={[e, old].map(entryOf)} />)
    for (const t of ['Up 2, from number 3', 'No change', '>NEW<', 'Down 3, from number 1', 'href="/lifetime/2026"', 'A published edition never changes']) expect(html).toContain(t)
    expect(renderToStaticMarkup(<Lifetime edition={old} editions={[e, old].map(entryOf)} />)).toContain('Read the 2027 edition')
  })
})

describe('the treemap', () => {
  it('gives every genre its exact share, inside the frame and without overlap', () => {
    const shares = [0.17, 0.166, 0.155, 0.132, 0.131, 0.11, 0.084, 0.018, 0.032]
    for (const [w, h] of [[1120, 493], [350, 438]]) {
      const tiles = squarify(shares, w, h)
      tiles.forEach((t, i) => expect(t.w * t.h / (w * h)).toBeCloseTo(shares[i] / shares.reduce((a, b) => a + b), 6))
      for (const t of tiles) expect(t.x >= -1e-6 && t.y >= -1e-6 && t.x + t.w <= w + 1e-6 && t.y + t.h <= h + 1e-6).toBe(true)
      tiles.forEach((a, i) => tiles.slice(i + 1).forEach(b => expect(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6).toBe(false)))
    }
    expect(squarify([], 10, 10)).toEqual([])
  })
  it('writes on each colour in the shade that reads better', () => {
    expect([textOn(GENRE_COLORS.rock), textOn(GENRE_COLORS.unclassified)]).toEqual(['#F7F5EF', '#292923'])
  })
})

it('formats credit and shares without false zeros', () => {
  expect([credited(2823.15), credited(9.96), credited(3.6), credited(2), credited(0.04)]).toEqual(['2,823', '10', '3.6', '2', '<0.1'])
  expect([percent(0.0806), percent(0.17), percent(0.0095), percent(0.00001)]).toEqual(['8.1%', '17.0%', '0.95%', '<0.01%'])
})
