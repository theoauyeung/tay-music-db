import type { ReactNode } from 'react'
import { readWaiting, readYears } from './data'
import { ForecastNav } from './ForecastNav'

export default async function ForecastLayout({ children }: { children: ReactNode }) {
  // Without the list the pages still work: only the switch between years is missing
  const [years, waiting] = await Promise.all([readYears(), readWaiting()]).catch(() => [[], null] as const)
  return <><ForecastNav years={waiting ? [waiting.year, ...years] : [...years]} />{children}</>
}
