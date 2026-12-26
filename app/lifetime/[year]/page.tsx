import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { LifetimePage } from '../LifetimePage'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ year: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Lifetime, ${(await params).year} edition · Tay Music DB`, description: 'The music that has stayed with me.' }
}

export default async function Page({ params }: Props) {
  const { year } = await params
  if (!/^\d{4}$/.test(year)) notFound()
  return <LifetimePage year={Number(year)} />
}
