import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { RotationItem } from '@/analytics/site/rotation-entries'
import { RotationArtists } from '@/app/components/Rotation'

const artist = (n: number, more: Partial<RotationItem> = {}): RotationItem =>
  ({ id: `a${n}`, name: `Artist ${n}`, artist: `Artist ${n}`, started: '2026-12-03', awayDays: null, plays: 10 + n, imageUrl: `https://cdn-images.dzcdn.net/images/artist/${n}/1000x1000-000000-80-0-0.jpg`, ...more })
const html = (kind: 'new' | 'back', artists: RotationItem[]) => renderToStaticMarkup(<RotationArtists kind={kind} artists={artists} />)

describe('artists in rotation', () => {
  it('are left out when there are none', () => {
    expect(html('new', [])).toBe('')
  })

  it('have a portrait, a name and their plays', () => {
    const out = html('new', [artist(1)])
    expect(out).toContain('New artists')
    expect(out).toContain('500x500')
    expect(out).toContain('11 plays since')
    expect(out).not.toContain('away')
  })

  it('show how long they were away when they return', () => {
    expect(html('back', [artist(1, { awayDays: 152 })])).toContain('5 months away')
  })

  it('fall back to a monogram without a photo', () => {
    const out = html('new', [artist(1, { imageUrl: null })])
    expect(out).not.toContain('<img')
    expect(out).toContain('aria-label="Artist 1"')
  })

  it('fold to one row of three', () => {
    const three = html('new', [1, 2, 3].map(n => artist(n))), four = html('new', [1, 2, 3, 4].map(n => artist(n)))
    expect(three).not.toContain('Show all')
    expect(four).toContain('Show all 4')
    expect(four).not.toContain('Artist 4')
  })
})
