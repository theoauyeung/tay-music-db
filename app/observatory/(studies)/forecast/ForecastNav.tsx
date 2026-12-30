'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import s from './forecast.module.css'

const BASE = '/observatory/forecast'
export const FORECAST_PAGES = [['', 'Forecast'], ['/race', 'The Race'], ['/simulator', 'Simulator'], ['/record', 'Track Record'], ['/method', 'Methodology']] as const

/** The pages of the year that is open, and the other years. `years`: newest first; the newest has no year in its address. */
export function ForecastNav({ years }: { years: number[] }) {
  const path = usePathname(), bar = useRef<HTMLElement>(null)
  const [, own, rest] = path.slice(BASE.length).match(/^(?:\/(\d{4}))?(.*)$/) ?? [], open = own ? Number(own) : years[0]
  // The method is the same for every year
  const at = (year: number | undefined, page: string) => `${BASE}${!year || year === years[0] || page === '/method' ? '' : `/${year}`}${page}`
  // On a phone the open page can lie outside the row
  useEffect(() => {
    const nav = bar.current, tab = nav?.querySelector<HTMLElement>('[aria-current]')
    if (nav && tab) nav.scrollLeft = tab.offsetLeft - nav.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2
  }, [path])
  return (
    <div className={s.bar}>
      <nav ref={bar} aria-label="Year-End Forecast" className={s.tabs}>
        <ul>{FORECAST_PAGES.map(([to, name]) => <li key={to}><Link href={at(open, to)} aria-current={(rest ?? '') === to ? 'page' : undefined}>{name}</Link></li>)}</ul>
      </nav>
      {years.length > 1 && rest !== '/method' && (
        <nav aria-label="Year of the forecast" className={s.years}>
          <ul>{years.map(y => <li key={y}><Link href={at(y, rest ?? '')} aria-current={y === open ? 'true' : undefined}>{y}</Link></li>)}</ul>
        </nav>
      )}
    </div>
  )
}
