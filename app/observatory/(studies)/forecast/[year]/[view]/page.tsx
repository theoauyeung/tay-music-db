import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { thisYear } from '../../clock'
import { readSeason } from '../../data'
import { Race, Record, Simulator } from '../../views'

const VIEWS = { race: { View: Race, name: 'The Race' }, simulator: { View: Simulator, name: 'Simulator' }, record: { View: Record, name: 'Track Record' } }
type Props = { params: Promise<{ year: string; view: string }> }
export const generateStaticParams = () => []

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year, view } = await params
  return { title: `${VIEWS[view as 'race']?.name ?? 'Forecast'} ${year} · Year-End Forecast` }
}

export default async function PastViewPage({ params }: Props) {
  const { year, view } = await params
  if (!Object.hasOwn(VIEWS, view) || !/^\d{4}$/.test(year)) notFound()
  const season = await readSeason(Number(year)), { View } = VIEWS[view as 'race']
  if (Number(year) === thisYear()) redirect(`/observatory/forecast/${view}`)
  if (!season?.past) notFound()
  return <View year={Number(year)} />
}
