import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { FIRST_EDITION, newestEdition } from '@/analytics/site/annual/edition'
import { getTimezone } from '@/data/database/settings'
import { EditionPage } from '../EditionPage'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ year: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `${(await params).year.slice(0, 4)} · The Annual Edition · Tay Music DB` }
}

export default async function YearPage({ params }: Props) {
  const { year: raw } = await params
  const year = /^\d{4}$/.test(raw) ? Number(raw) : NaN
  const now = new Date()
  const timezone = await getTimezone()
  if (!(year >= FIRST_EDITION && year <= newestEdition(now, timezone))) notFound()
  return <EditionPage year={year} now={now} timezone={timezone} />
}
