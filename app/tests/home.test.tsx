import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import Home from '@/app/page'
import { Masthead } from '@/app/components/Masthead'
import { COLLECTION } from '@/app/home/collection'
import { DURATION, advance, shuffle, skip, start, type Playback } from '@/app/home/playback'
import { STAGES } from '@/app/home/stages'
import { isOptimizableImageUrl } from '@/data/artwork/hosts'

const N = COLLECTION.length
const run = (p: Playback, steps: number) => Array.from({ length: steps }).reduce<Playback>(q => advance(q, N), p)

describe('the records', () => {
  it('are complete, unique and served from known hosts', () => {
    expect(COLLECTION.map(r => `${r.title} ${r.year}`)).toEqual([
      'Definitely Maybe 1994', 'Discovery 2001', 'Modal Soul 2005', 'The Stone Roses 1989', 'Blonde 2016',
      'Abbey Road 1969', 'Not Waving, But Drowning 2019', 'Racing Mount Pleasant 2025', 'Metaphorical Music 2003',
      'The Queen Is Dead 1986', 'We Will Always Love You 2020', 'Ants From Up There 2022',
      '(What’s the Story) Morning Glory? 1995', 'Let’s Start Here. 2023', 'Luv(sic) Hexalogy 2015',
      'The New Abnormal 2020', 'hopefully ! 2025', 'In Rainbows 2007',
      'Shore 2020', 'Rubber Soul 1965', 'OK Computer 1997', 'No Bad Memories 2026', 'Imaginal Disk 2024',
    ])
    expect(new Set(COLLECTION.map(r => r.cover)).size).toBe(N)
    for (const r of COLLECTION) {
      expect(isOptimizableImageUrl(r.cover)).toBe(true)
      for (const c of [r.label, r.labelInk, r.wash]) expect(c).toMatch(/^#[0-9A-F]{6}$/)
    }
  })

  it('never show the same artist twice running', () => {
    COLLECTION.forEach((r, i) => expect(r.artist).not.toBe(COLLECTION[(i + 1) % N].artist))
  })

  it('take about three seconds each', () => {
    const total = DURATION.enter + DURATION.open + DURATION.close
    expect(total).toBeGreaterThanOrEqual(2800)
    expect(total).toBeLessThanOrEqual(3300)
  })
})

describe('the shuffle', () => {
  const artists = COLLECTION.map(r => r.artist)

  it('has every record once and never the same artist twice running', () => {
    for (let n = 0; n < 500; n++) {
      const order = shuffle(artists)
      expect([...order].sort((a, b) => a - b)).toEqual([...COLLECTION.keys()])
      order.forEach((r, i) => expect(artists[r]).not.toBe(artists[order[(i + 1) % N]]))
    }
  })

  it('differs between visits and can start on any record', () => {
    const orders = Array.from({ length: 1000 }, () => shuffle(artists))
    expect(new Set(orders.map(String)).size).toBeGreaterThan(990)
    expect(new Set(orders.map(o => o[0])).size).toBe(N)
  })

  it('keeps the order of the list when no other will do', () => {
    expect(shuffle(['A', 'A', 'A'])).toEqual([0, 1, 2])
  })
})

describe('the sequence', () => {
  it('shows every record in order and starts again', () => {
    const seen: number[] = []
    let p = start(N)
    for (let i = 0; i <= N; i++) { seen.push(p.at); p = run(p, 3) }
    expect(seen).toEqual([...COLLECTION.keys(), 0])
  })

  it('can start anywhere', () => {
    expect(start(N, N - 1)).toMatchObject({ at: N - 1, next: 0, phase: 'enter' })
  })

  it('has one record leave as the next enters', () => {
    const p = run(start(N), 3)
    expect(p).toMatchObject({ at: 1, leaving: 0, phase: 'enter' })
    expect(advance(p, N)).toMatchObject({ at: 1, leaving: null, phase: 'open' })
  })

  it('puts an open record away before moving, in either direction', () => {
    const open = run(start(N), 1)
    const back = skip(open, -1, N)
    expect(back).toMatchObject({ at: 0, phase: 'close', next: N - 1, direction: -1 })
    expect(advance(back, N)).toMatchObject({ at: N - 1, leaving: 0, phase: 'enter', direction: -1 })
    expect(run(back, 2).direction).toBe(1)
    expect(skip(skip(open, 1, N), 1, N).next).toBe(2)
    expect(skip(start(N), 1, N)).toMatchObject({ at: 1, leaving: 0, phase: 'enter' })
  })
})

describe('the homepage', () => {
  const html = renderToStaticMarkup(<Home />)

  it('has its parts in order', () => {
    const at = ['aria-label="Main"', 'Tay Music DB.</h1>', 'Explore the Archive', 'Records that stay with me', 'The Data Behind the Music', 'Updated daily.', 'Est. December 2026'].map(x => html.indexOf(x))
    expect(at.every(i => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })

  it('calls estimates estimates and the credit split provisional', () => {
    const pages = STAGES.pages.points.map(p => p.text).join(' ')
    expect(STAGES.pages.basis).toBe('estimated')
    expect(pages).toMatch(/estimate/)
    expect(pages).toMatch(/provisional/)
    expect(pages).not.toMatch(/80|20%/)
  })

  it('is reached from the logo and from Home on every page', () => {
    for (const current of ['weekly', 'monthly', 'yearly', 'observatory']) {
      const m = renderToStaticMarkup(<Masthead current={current} issue="" />)
      expect(m.match(/href="\/"/g)).toHaveLength(2)
      expect(m).toContain(`href="/${current}"`)
    }
  })
})
