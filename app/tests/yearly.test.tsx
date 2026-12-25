import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { loadAnnualEdition } from '@/analytics/site/annual/load'
import { AnnualEdition } from '@/app/yearly/AnnualEdition'
import { PreviewPage } from '@/app/yearly/preview/PreviewPage'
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
    for (const text of ['The Race to Number One', 'June averaged', 'A Few Memorable Moments', 'Added when the month is over', 'Next update after July ends', '30 June 2027']) expect(html).toContain(text)
    // Every artist drawn together has a colour of its own
    const colors = raceColors(data.race!)
    for (const metric of ['plays', 'minutes'] as const) expect(new Set(data.race!.field[metric].map(k => colors.get(k))).size).toBe(data.race!.field[metric].length)
  }, 30_000)
  it('becomes a finished edition, still reachable the next year', async () => {
    const html = renderToStaticMarkup(<AnnualEdition data={await load('december')} newest={2028} />)
    for (const text of ['A Year in Listening', 'ARTIST OF THE YEAR<', 'Twelve months, complete', 'href="/yearly/2028"']) expect(html).toContain(text)
    for (const text of ['SO FAR', 'IN PROGRESS', 'still to come']) expect(html).not.toContain(text)
  }, 60_000)
  it('links the real page to the sample, and the sample back, never to itself', async () => {
    const sample = 'href="/yearly/preview"'
    expect(renderToStaticMarkup(<Teaser year={2027} newest={2027} />)).toContain(sample)
    const data = await load('february')
    expect(renderToStaticMarkup(<AnnualEdition data={data} newest={2027} />)).toContain(sample)
    const preview = renderToStaticMarkup(await PreviewPage({ stage: 'february' }))
    for (const text of ['Design preview.', 'is invented', 'href="/yearly"', 'href="/yearly/preview/december"']) expect(preview).toContain(text)
    expect(preview).not.toContain(sample)
  }, 30_000)
  it('shows every section and an artist new to the archive in the sample', async () => {
    const html = renderToStaticMarkup(await PreviewPage({ stage: 'july' }))
    for (const text of ['The Artists', 'On Repeat', 'The Records', 'Twelve Months in Music', 'The Race to Number One', 'A Few Memorable Moments', 'NEW TO THE ARCHIVE', 'BIGGEST COMEBACK', 'Listening Habits']) expect(html).toContain(text)
  }, 30_000)
})
