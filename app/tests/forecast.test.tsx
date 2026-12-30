import { renderToReadableStream } from 'react-dom/server.browser'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { before, darkHorses, isOpen, onTheWay, keepForecasts, NO_CHANGE, openFutures, openScenario, packOf, type Contender, type ForecastYear, type FuturesFile, type Outcome, type PastForecast, type ScenarioFile } from '@/analytics/site/observatory/forecast'
import { SAMPLE } from '@/app/observatory/preview/sample'
import { ForecastNav } from '@/app/observatory/(studies)/forecast/ForecastNav'
import { chance, leadersOf, steps } from '@/app/observatory/(studies)/forecast/words'

const store = vi.hoisted(() => ({ years: [2026], today: '2026-12-29', path: '/observatory/forecast/race' }))
const contender = (id: string, x: Partial<Contender> = {}): Contender => ({ id, now: 1, place: 1, so_far: 10, low: 80, estimate: 100, high: 130, first: 0.5, top5: 0.9, top10: 1, places: [0.5, ...Array(9).fill(0.05)], lately: 0.1, share: 0.1, ...x })
const forecast = (as_of: string, x: Partial<PastForecast> = {}): PastForecast => ({
  as_of, how: 'replayed', made_on: '2026-12-29', model: '2', observed: 500, total: { estimate: 1000, low: 800, high: 1300, level: 0.8 }, path: [['2026-12-31', 700, 900, 1000, 1100, 1400]],
  settings: { level: { kept: 3, of: 16, memory: [4, 8], drift: [0.05, 0.1] }, shares: { kept: 9, of: 54, memory: [8, 26], drift: [0.1, 0.2], pull: [0.95, 1] } },
  artists: [contender('a'), contender('b', { now: 9, place: 4, first: 0.2, top5: 0.25, top10: 0.3 })], songs: [contender('s')], albums: [contender('l')], ...x,
})
const person = (name: string) => ({ name, artist_name: null, image_url: null })
const YEAR: ForecastYear = { year: 2026, names: { artists: { a: person('Artist A'), b: person('Artist B') }, songs: { s: person('Song') }, albums: { l: person('Album') } }, forecasts: [forecast('2025-12-31', { observed: 0, artists: [contender('a', { now: null }), contender('b', { now: null, first: 0.6, top10: 0.3 })] }), forecast('2026-06-30'), forecast('2026-07-06', { how: 'published' })] }
const OUTCOME: Outcome = { year: 2026, until: '2026-12-28', complete: false, total: 950, running: [['2026-01-01', 5], ['2026-06-30', 500], ['2026-12-28', 950]], names: YEAR.names, artists: { a: [1, 90], b: [12, 20] }, songs: { s: [1, 100] }, albums: { l: [2, 70] } }

vi.mock('@/analytics/site/observatory/store', async load => ({ ...await load<object>(), readResult: async () => (store.years.length ? { ...SAMPLE.wrapped_forecast, result: { ...SAMPLE.wrapped_forecast.result, year: store.years.at(-1)! } } : null), readForecastYears: async () => store.years, readForecastYear: async (y: number) => (store.years.includes(Number(y)) ? { ...YEAR, year: Number(y) } : null), readOutcome: async (y: number) => (y === 2026 ? { ...OUTCOME, complete: store.today > '2026-12-31' } : null) }))
vi.mock('@/analytics/site/observatory/evaluations', async load => ({ ...await load<object>(), loadEvaluations: async () => null }))
vi.mock('@/app/observatory/(studies)/forecast/clock', () => ({ today: () => store.today, thisYear: () => Number(store.today.slice(0, 4)) }))
vi.mock('@/app/observatory/readiness', () => ({ loadArchive: async () => null }))
vi.mock('next/navigation', async load => ({ ...await load<object>(), usePathname: () => store.path, redirect: (to: string) => { throw new Error(`redirect ${to}`) }, notFound: () => { throw new Error('not found') } }))

const pack = (a: { buffer: ArrayBufferLike }) => Buffer.from(a.buffer as ArrayBuffer).toString('base64')

describe('the archive', () => {
  it('never replaces a forecast that is stored', () => {
    const fresh = { ...YEAR, forecasts: [forecast('2026-06-30', { observed: 999 }), forecast('2026-08-31')] }
    const { year, added } = keepForecasts(YEAR, fresh)
    expect(added).toEqual(['2026-08-31'])
    expect(year.forecasts.map(f => f.as_of)).toEqual(['2025-12-31', '2026-06-30', '2026-07-06', '2026-08-31'])
    expect(year.forecasts[1]).toBe(YEAR.forecasts[1])
    expect(keepForecasts(null, YEAR).added).toHaveLength(3)
  })

  it('knows for which forecasts the simulated years are kept', () => {
    expect(YEAR.forecasts.map(f => packOf(f, '2026-07-06'))).toEqual(['2025-12-31', '2026-06-30', 'current'])
    expect(packOf(forecast('2026-05-04'), '2026-07-06')).toBeNull()
  })

  it('compares with a forecast that is old enough', () => {
    expect(before(YEAR.forecasts, YEAR.forecasts[2], 7)?.as_of).toBe('2025-12-31')
    expect(before(YEAR.forecasts, YEAR.forecasts[2], 6)?.as_of).toBe('2026-06-30')
    expect(before(YEAR.forecasts, YEAR.forecasts[0], 7)).toBeNull()
  })

  it('compares an unfinished year on the same date, not with its end', () => {
    const f = forecast('2026-06-30', { path: [['2026-07-07', 480, 500, 520, 540, 560], ['2026-10-01', 600, 700, 800, 850, 900], ['2026-12-31', 700, 900, 1000, 1100, 1400]] })
    const way = onTheWay(f, { ...OUTCOME, running: [['2026-06-30', 500], ['2026-09-30', 700], ['2026-10-02', 720], ['2026-12-28', 950]] })
    expect(way).toEqual({ date: '2026-10-01', middle: 800, heard: 710, inside: true })
    expect(onTheWay(f, { ...OUTCOME, until: '2026-07-01' })).toBeNull()
  })

  it('finds dark horses only below fifth place, and none before the year has begun', () => {
    const rows = [contender('top', { now: 2, place: 1 }), contender('up', { now: 14, place: 9, top10: 0.4 }), contender('down', { now: 6, place: 8 }), contender('new', { now: null, place: 12, top10: 0.1 }), contender('no', { now: 30, place: 20, top10: 0.01 })]
    expect(darkHorses(rows).map(r => r.id)).toEqual(['up', 'new'])
    expect(darkHorses(rows.map(r => ({ ...r, now: null })))).toEqual([])
  })
})

describe('the simulated years', () => {
  it('are read back as they were written', () => {
    const f: FuturesFile = { as_of: '2026-06-30', year: 2026, draws: 2, observed: 10, dates: ['2026-09-30', '2026-12-31'], ids: ['a', 'b'], so_far: [4, 5], places: 2, with_path: 1,
      total: pack(new Uint32Array([20, 40, 15, 30])), top: pack(new Uint16Array([1, 0, 65535, 1])), amount: pack(new Uint32Array([9, 8, 7, 6])), path: pack(new Uint32Array([6, 9, 3, 7])) }
    const all = openFutures(f)
    expect(all.winners).toEqual([1, null])
    expect(all.finals).toEqual([40, 30])
    expect([...all.totalsOn(1)]).toEqual([30, 40])
    expect(all.year(1)).toEqual({ total: [15, 30], top: [{ n: null, amount: 7, path: [3, 7] }, { n: 1, amount: 6, path: null }] })
  })

  // Two years, artists a and b and one without a name; 10 days, then the rest of 100
  const s: ScenarioFile = { as_of: '2026-06-30', year: 2026, draws: 2, observed: 100, days: [10, 100], ids: ['a', 'b'], so_far: [50, 40], others: 1, scale: 1,
    future: pack(new Uint16Array([10, 100, 20, 60, 5, 30, 10, 50, 20, 90, 5, 30])), others_so_far: pack(new Float32Array([10, 10])), total: pack(new Float32Array([40, 200, 40, 180])) }
  const project = openScenario(s), of = (p: ReturnType<typeof project>, n: number) => p.artists.find(x => x.n === n)!

  it('give the official forecast when nothing is changed', () => {
    const p = project({ ...NO_CHANGE, span: 1 })
    expect(p.total.estimate).toBe(290)
    expect([of(p, 0).first, of(p, 1).first]).toEqual([0.5, 0.5]) // 150 and 100, then 100 and 130
    expect(of(p, 0).range.estimate).toBe(125)
  })

  it('tell extra listening from listening that is only divided differently', () => {
    const extra = project({ ...NO_CHANGE, extra: { who: 1, minutes: 3 } })
    expect(extra.total.estimate).toBe(320)
    expect(of(extra, 1).range.estimate).toBe(145)
    const move = project({ ...NO_CHANGE, span: 1, move: { from: 0, to: 1, part: 0.5 } })
    expect(move.total.estimate).toBe(290)
    expect([of(move, 0).range.estimate, of(move, 1).range.estimate]).toEqual([87.5, 152.5])
    expect(of(move, 1).first).toBe(1)
  })

  it('can stop an artist, with the time lost or spent on others, and change the volume', () => {
    const lost = project({ ...NO_CHANGE, span: 1, stop: { who: 0, spread: false } })
    expect(of(lost, 0).range.estimate).toBe(50)
    expect(lost.total.estimate).toBe(215)
    expect(project({ ...NO_CHANGE, span: 1, stop: { who: 0, spread: true } }).total.estimate).toBeCloseTo(290)
    expect(project({ ...NO_CHANGE, span: 0, volume: 0.5 }).total.estimate).toBe(310)
  })
})

describe('the pages of the forecast', () => {
  const PAGES = { race: () => import('@/app/observatory/(studies)/forecast/race/page'), simulator: () => import('@/app/observatory/(studies)/forecast/simulator/page'), record: () => import('@/app/observatory/(studies)/forecast/record/page'), method: () => import('@/app/observatory/(studies)/forecast/method/page') }
  const html = async (page: { default: () => React.ReactElement | Promise<React.ReactElement> }) => {
    const stream = await renderToReadableStream(await page.default())
    await stream.allReady
    return (await new Response(stream).text()).replaceAll('<!-- -->', '')
  }

  it('are reached from one navigation, with the open one marked', () => {
    const nav = renderToStaticMarkup(<ForecastNav years={[2026]} />)
    expect(nav.match(/href="[^"]+"/g)).toEqual(['', '/race', '/simulator', '/record', '/method'].map(x => `href="/observatory/forecast${x}"`))
    expect(nav.match(/aria-current/g)).toHaveLength(1)
  })

  it('show the archive, and say which forecasts were made later', async () => {
    store.years = [2026]
    const race = await html(await PAGES.race())
    for (const part of ['The race to number one.', 'Artist A', 'The dark horses', 'published at the time']) expect(race).toContain(part)
    expect(await html(await PAGES.simulator())).toMatch(/The Multiverse[\s\S]*The Scenario Room[\s\S]*never changes the official forecast/)
    const record = await html(await PAGES.record())
    for (const part of ['The Forecast Time Machine', 'by 28 December', 'too early to compare']) expect(record).toContain(part)
    expect(record).not.toMatch(/Does 70% mean|Against simple guesses/)
    const method = await html(await PAGES.method())
    for (const part of ['How we predict the year.', 'Inside the TAY Music DB forecasting model.', 'Learning from the past', 'How much music will I listen to?', 'What music will I listen to?', 'Combining the two', 'Turning simulations into probabilities', 'Testing the forecast', 'Illustrative example', '1,080 ÷ 2,000']) expect(method).toContain(part)
    for (const page of [race, record, method]) expect(page).not.toMatch(/NaN|undefined|Infinity/)
  }, 20_000)

  it('wait for the new year from 1 January until its first forecast, by the clock alone', async () => {
    const main = await import('@/app/observatory/(studies)/forecast/page')
    store.years = [2026]
    store.today = '2027-01-01'
    for (const [page, at] of [[main, ''], [await PAGES.race(), '/race'], [await PAGES.simulator(), '/simulator'], [await PAGES.record(), '/record']] as const) {
      const text = await html(page)
      for (const part of ['The forecast of 2027.', 'Opens on 1 February', `href="/observatory/forecast/2026${at}"`]) expect(text).toContain(part)
    }
    store.today = '2027-02-01'
    expect(await html(await PAGES.race())).toContain('on its way')
    expect([isOpen(2027, '2026-12-31'), isOpen(2027, '2027-01-30'), isOpen(2027, '2027-01-31'), isOpen(2026, '2026-12-28')]).toEqual([false, false, true, true])
  }, 20_000)

  it('move to the new year when it opens, and keep the old one at an address of its own', async () => {
    store.years = [2026, 2027]
    store.today = '2027-02-01'
    expect(await html(await PAGES.race())).toContain('YEAR-END FORECAST 2027')
    const front = await import('@/app/observatory/(studies)/forecast/[year]/page'), views = await import('@/app/observatory/(studies)/forecast/[year]/[view]/page')
    const open = (year: string) => front.default({ params: Promise.resolve({ year }) }), view = (year: string, view: string) => views.default({ params: Promise.resolve({ year, view }) })
    const old = await html({ default: () => open('2026') })
    for (const part of ['The forecast of 2026.', '2026 ENDED AT', '950', 'The final top five', 'What it became', ...['race', 'simulator', 'record'].map(x => `href="/observatory/forecast/2026/${x}"`)]) expect(old).toContain(part)
    expect(old).not.toMatch(/NaN|undefined/)
    for (const x of ['race', 'simulator', 'record']) expect(await html({ default: () => view('2026', x) })).toContain('YEAR-END FORECAST 2026')
    await expect(open('2027')).rejects.toThrow('redirect /observatory/forecast')
    await expect(view('2027', 'race')).rejects.toThrow('redirect /observatory/forecast/race')
    for (const wrong of [open('1999'), open('x'), view('2026', 'method'), view('2026', 'toString')]) await expect(wrong).rejects.toThrow('not found')
    store.path = '/observatory/forecast/2026/race'
    const nav = renderToStaticMarkup(<ForecastNav years={[2027, 2026]} />)
    for (const to of ['/2026', '/2026/record', '/method', '/race', '/2026/race']) expect(nav).toContain(`href="/observatory/forecast${to}"`)
  }, 20_000)

  it('stand without any forecast', async () => {
    store.years = []
    store.today = '2026-12-29'
    for (const page of Object.values(PAGES)) expect(await html(await page())).not.toMatch(/NaN|undefined|Infinity/)
  }, 20_000)

  it('never call something open certain, and keep the colours for the whole year', () => {
    expect([0, 0.001, 0.47, 0.999, 1].map(chance)).toEqual(['0%', '<1%', '47%', '>99%', '100%'])
    expect(leadersOf(YEAR).artists).toEqual(['b', 'a'])
    expect(steps(84981)).toEqual([0, 25000, 50000, 75000])
  })
})
