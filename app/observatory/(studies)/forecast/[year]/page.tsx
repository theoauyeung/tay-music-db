import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { thisYear } from '../clock'
import { readSeason } from '../data'
import { Head } from '../pieces'
import s from '../forecast.module.css'
import { PastYear } from './PastYear'

type Props = { params: Promise<{ year: string }> }
/** Made when first asked for, and kept. */
export const generateStaticParams = () => []

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year } = await params
  return { title: `${year} · Year-End Forecast`, description: `How the forecast of ${year} went, and how the year ended.` }
}

/** A finished year. The one we are in is at /observatory/forecast, and moves here on 1 January. */
export default async function PastYearPage({ params }: Props) {
  const { year } = await params, season = /^\d{4}$/.test(year) ? await readSeason(Number(year)) : null
  if (Number(year) === thisYear()) redirect('/observatory/forecast')
  if (!season?.past) notFound()
  return (
    <article className={s.article}>
      <Head label="YEAR-END FORECAST / ARCHIVE" title={`The forecast of ${year}.`} line="How it went, and how the year ended." />
      <PastYear season={season} />
    </article>
  )
}
