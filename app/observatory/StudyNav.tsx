'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { pathOf, STUDIES } from './studies'
import s from './observatory.module.css'

const PAGES = [{ href: '/observatory', name: ['', 'Overview'] }, ...STUDIES.map(x => ({ href: pathOf(x), name: x.short }))]

/** The second row of navigation, on every page of the Observatory. */
export function StudyNav() {
  const path = usePathname()
  return (
    <nav aria-label="Observatory" className={s.nav}>
      <ul>
        {PAGES.map(({ href, name: [lead, name] }) => (
          <li key={href}><Link href={href} aria-current={path === href ? 'page' : href !== '/observatory' && path.startsWith(`${href}/`) ? 'true' : undefined}>{lead && <i>{lead}</i>}{name}</Link></li>
        ))}
      </ul>
    </nav>
  )
}
