import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { AnnualEdition } from '@/app/yearly/AnnualEdition'
import { MOCK_TIMEZONE, mockDb, STAGES } from '@/app/yearly/preview/mock'
import { raceColors } from '@/app/yearly/RaceChart'
import { Teaser } from '@/app/yearly/Teaser'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), notFound: () => { throw new Error('NOT_FOUND') } }))

const load = (stage: 'february' | 'july' | 'december') => loadAnnualEdition(mockDb(STAGES[stage].now), 2027, MOCK_TIMEZONE, STAGES[stage].now)

describe('the annual page', () => {
  it('is a teaser until February, with a way to the monthly page', () => {
    const html = renderToStaticMarkup(<Teaser year={2027} newest={2027} />)
    for (const text of ['2027.', 'The First Annual Edition', '1 February', 'href="/monthly"']) expect(html).toContain(text)
    expect(html).not.toContain('/yearly/2026')
  })
  it('starts small, and leaves out what is not ready', async () => {
    const html = renderToStaticMarkup(<AnnualEdition data={await load('february')} newest={2027} />)
    for (const text of ['A Year in Progress', 'ARTIST OF THE YEAR SO FAR', 'Twelve Months in Music', '1 of 12 months complete', 'still to come', 'IN PROGRESS']) expect(html).toContain(text)
    for (const text of ['The Race to Number One', 'averaged', 'Coming Soon']) expect(html).not.toContain(text)
  }, 30_000)
  it('adds the race and comparisons as the year goes on', async () => {
    const data = await load('july')
    const html = renderToStaticMarkup(<AnnualEdition data={data} newest={2027} />)
    for (const text of ['The Race to Number One', 'June averaged', 'A Few Memorable Moments', '>Open July →<']) expect(html).toContain(text)
    // Every artist drawn together has a colour of its own
    const colors = raceColors(data.race!)
    for (const metric of ['plays', 'minutes'] as const) expect(new Set(data.race!.field[metric].map(k => colors.get(k))).size).toBe(data.race!.field[metric].length)
  }, 30_000)
  it('becomes a finished edition, still reachable the next year', async () => {
    const html = renderToStaticMarkup(<AnnualEdition data={await load('december')} newest={2028} />)
    for (const text of ['A Year in Listening', 'ARTIST OF THE YEAR<', 'Twelve months, complete', 'href="/yearly/2028"']) expect(html).toContain(text)
    for (const text of ['SO FAR', 'IN PROGRESS', 'still to come']) expect(html).not.toContain(text)
  }, 60_000)
  it('has no preview in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { default: Preview } = await import('@/app/yearly/preview/page')
    await expect(Preview({ searchParams: Promise.resolve({}) })).rejects.toThrow('NOT_FOUND')
    vi.unstubAllEnvs()
  })
})
