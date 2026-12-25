import type { Metadata } from 'next'
import { defaultEdition } from '@/analytics/site/annual/edition'
import { getTimezone } from '@/data/database/settings'
import { EditionPage } from './EditionPage'

export const metadata: Metadata = { title: 'The Annual Edition · Tay Music DB', description: 'A year of listening, month by month.' }
// The edition opens and closes by the clock, so the page is never fixed at build time.
export const dynamic = 'force-dynamic'

export default async function YearlyPage() {
  const now = new Date()
  const timezone = await getTimezone()
  return <EditionPage year={defaultEdition(now, timezone)} now={now} timezone={timezone} />
}
