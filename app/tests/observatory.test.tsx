import { readFileSync, writeFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { SAMPLE } from '@/app/observatory/preview/sample'
import { studyResult } from '@/app/observatory/StudyResult'
import { STUDIES } from '@/app/observatory/studies'
import { StudyNav } from '@/app/observatory/StudyNav'
import { NOTES } from '@/app/methodology/notes'
import { publishable } from '@/analytics/site/observatory/schemas'

// The real pages with the sample behind them: what is tested is the pages, not the storage
const store = vi.hoisted(() => ({ results: {} as Record<string, unknown>, path: '/observatory' }))
vi.mock('@/analytics/site/observatory/store', async load => ({ ...await load<object>(), loadResults: async () => store.results, readResult: async (f: string) => store.results[f] ?? null, readForecastYears: async () => [], readForecastYear: async () => null, readOutcome: async () => null }))
vi.mock('@/analytics/site/observatory/evaluations', async load => ({ ...await load<object>(), loadEvaluations: async () => null }))
vi.mock('@/app/observatory/readiness', () => ({ loadArchive: async () => null }))
vi.mock('next/navigation', async load => ({ ...await load<object>(), usePathname: () => store.path, useRouter: () => ({ replace() {} }) }))

const FIXTURE = 'analytics/tests/fixtures/observatory-sample.json'
const json = JSON.stringify(SAMPLE, null, 1) + '\n'
if (process.env.UPDATE_SAMPLE) writeFileSync(FIXTURE, json)

describe('sample data', () => {
  it('matches the fixture the Python schemas are tested against', () => {
    expect(readFileSync(FIXTURE, 'utf8')).toBe(json)
  })

  it('can never appear on the live page, even if it claims to be validated', () => {
    for (const { feature } of STUDIES) {
      const e = SAMPLE[feature]
      expect(e.simulated).toBe(true)
      const validated = { ...e, validation: { passed: true, checks: [] } }
      expect(publishable(feature, validated)).toBeNull()
      expect(publishable(feature, { ...validated, simulated: false })).not.toBeNull()
      expect(publishable(feature, { ...e, simulated: false })).toBeNull()
    }
  })

  it('is consistent with itself', () => {
    const f = SAMPLE.wrapped_forecast.result
    expect(f.trajectory.every(p => (p.observed == null) !== (p.projected == null))).toBe(true)
    expect(f.number_one.reduce((s, a) => s + a.probability, 0)).toBeLessThanOrEqual(1)
    expect(f.rankings.artists.reduce((s, a) => s + a.projected_minutes.estimate, 0)).toBeLessThan(f.projected_minutes.estimate)
    for (const x of SAMPLE.listening_states.result.periods) expect(x.shares.reduce((a, b) => a + b.share, 0)).toBeCloseTo(1, 1)
    for (const e of SAMPLE.obsession_analysis.result.episodes) {
      expect(Math.max(...e.weekly.map(w => w.plays))).toBe(e.peak_plays)
      expect(e.weekly.some(w => w.week === e.peak_week)).toBe(true)
    }
    const ids = new Set(SAMPLE.musical_universe.result.artists.map(a => a.artist_id))
    for (const n of SAMPLE.musical_universe.result.networks) {
      expect(n.nodes.every(x => ids.has(x.artist_id) && x.x > 0 && x.x < 1 && x.y > 0 && x.y < 1)).toBe(true)
      expect(n.edges.every(x => ids.has(x.source) && ids.has(x.target))).toBe(true)
    }
  })
})

describe('studies', () => {
  it('begin with the forecast', () => {
    expect(STUDIES.map(x => x.anchor)).toEqual(['forecast', 'obsession', 'universe', 'states'])
  })

  it('draw the sample, and nothing without a result', () => {
    for (const { feature } of STUDIES) {
      expect(renderToStaticMarkup(studyResult(feature, SAMPLE)!)).toContain('<svg')
      expect(studyResult(feature, {})).toBeNull()
    }
  })

  it('cope with a result in which nothing was found', () => {
    const empty = { ...SAMPLE, obsession_analysis: { ...SAMPLE.obsession_analysis, result: { episodes: [] } }, musical_universe: { ...SAMPLE.musical_universe, result: { artists: [], networks: [] } } }
    expect(renderToStaticMarkup(studyResult('obsession_analysis', empty)!)).toContain('No obsessions')
    expect(renderToStaticMarkup(studyResult('musical_universe', empty)!)).toContain('No network')
  })
})

describe('the ranking of songs', () => {
  it('goes by plays wherever songs are listed, with no other choice', () => {
    for (const f of ['app/[period]/page.tsx', 'app/yearly/AnnualEdition.tsx']) {
      const code = readFileSync(f, 'utf8')
      expect(code).toContain('rankings.tracks.plays')
      expect(code).not.toContain('Rank tracks by')
    }
    expect(readFileSync('app/eras/ChapterView.tsx', 'utf8')).toContain("ordered(c.songs, 'plays')")
  })
})

describe('the pages', () => {
  const PAGES = { obsession: () => import('@/app/observatory/(studies)/obsession/page'), universe: () => import('@/app/observatory/(studies)/universe/page'), forecast: () => import('@/app/observatory/(studies)/forecast/page'), states: () => import('@/app/observatory/(studies)/states/page') }
  /** Async parts inside a page are resolved the way the server does it. */
  const render = async (page: { default: () => Promise<React.ReactElement> }) => {
    const { renderToReadableStream } = await import('react-dom/server.browser')
    const stream = await renderToReadableStream(await page.default())
    await stream.allReady
    return new Response(stream).text()
  }

  it('mark the open page, and only that one, in a navigation that is the same everywhere', () => {
    for (const path of ['/observatory', ...STUDIES.map(x => `/observatory/${x.anchor}`)]) {
      store.path = path
      const nav = renderToStaticMarkup(<StudyNav />)
      expect(nav.match(/href="[^"]+"/g)).toEqual(['/observatory', ...STUDIES.map(x => `/observatory/${x.anchor}`)].map(x => `href="${x}"`))
      expect(nav.match(/<a[^>]*aria-current="page"[^>]*>/g)!.join()).toContain(`href="${path}"`)
      expect(nav.match(/aria-current/g)).toHaveLength(1)
    }
  })

  it('introduce every study on the overview, and call a drawing without data an illustration', async () => {
    const overview = await import('@/app/observatory/(studies)/page')
    store.results = SAMPLE
    const full = await render(overview)
    for (const x of STUDIES) for (const part of [x.title, x.summary, x.field.toUpperCase(), `href="/observatory/${x.anchor}"`]) expect(full).toContain(part)
    expect(full).toContain('href="/methodology"')
    expect(full).not.toMatch(/Illustration only|NaN|undefined/)
    store.results = {}
    expect((await render(overview)).split('Illustration only')).toHaveLength(5)
  }, 20_000) // loads all four studies: slow while the other files run

  it('give each study its question and its results, or say what is missing, and leave the method to its button', async () => {
    for (const x of STUDIES) {
      store.results = SAMPLE
      const html = await render(await PAGES[x.anchor]())
      expect(html).toContain(x.anchor === 'states' ? '>The ways I listen.</h1>' : `>${x.title}</h1>`)
      expect(html).toContain(x.anchor === 'states' ? 'An anatomy of musical engagement.' : NOTES.find(n => n.id === x.anchor)!.question)
      // The Forecast has its method in a navigation of its own
      if (x.anchor !== 'forecast') expect(html).toContain(`href="/observatory/${x.anchor}/method"`)
      expect(html).not.toContain('Limitations</h3>')
      expect(html).not.toMatch(/NaN|undefined|AWAITING DATA/)
      store.results = {}
      expect(await render(await PAGES[x.anchor]())).toContain('AWAITING DATA')
    }
  })

  it('explain each method on a page of its own, outside search engines', async () => {
    const page = await import('@/app/observatory/(studies)/[study]/method/page')
    const others = STUDIES.filter(x => x.anchor !== 'forecast')
    expect(page.generateStaticParams()).toEqual(others.map(x => ({ study: x.anchor })))
    for (const x of others) for (const results of [SAMPLE, {}]) {
      store.results = results
      const props = { params: Promise.resolve({ study: x.anchor }) }
      const html = await render({ default: () => page.default(props) })
      for (const part of ['Methodology and validation</h1>', 'Limitations</h3>', `href="/observatory/${x.anchor}"`, `href="/methodology#${x.anchor}"`]) expect(html).toContain(part)
      expect(html).not.toMatch(/NaN|undefined/)
      expect((await page.generateMetadata(props)).robots).toEqual({ index: false })
    }
  })
})
