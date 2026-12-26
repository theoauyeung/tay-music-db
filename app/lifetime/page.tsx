import type { Metadata } from 'next'
import { LifetimePage } from './LifetimePage'

export const metadata: Metadata = { title: 'Lifetime · Tay Music DB', description: 'The music that has stayed with me.' }
// A new edition appears by itself, without a deployment.
export const dynamic = 'force-dynamic'

export default function Page() {
  return <LifetimePage />
}
