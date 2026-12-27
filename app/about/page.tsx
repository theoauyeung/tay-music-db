import type { Metadata } from 'next'
import { createServerClient } from '@/data/database/server'
import { current } from '@/data/hundred/store'
import { readYears } from '@/data/hundred/years'
import { About } from './About'

export const metadata: Metadata = { title: 'About · Tay Music DB', description: 'About Theo Au-Yeung, and the definitive hundred: a personal ranking of favourite songs.' }

// Publishing in the editor renews the page at once; the hour is only a safety net.
// If storage does not answer, this throws and visitors keep the page they had.
export const revalidate = 3600

export default async function AboutPage() {
  const db = createServerClient()
  const [collection, years] = await Promise.all([current(db), readYears(db)])
  return <About collection={collection} years={years} />
}
