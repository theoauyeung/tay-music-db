import type { ReactNode } from 'react'
import Link from 'next/link'
import { FIRST_EDITION, isEditionOpen } from '@/analytics/site/annual/edition'

const INK = '#292923'
const IVORY = '#F7F5EF'
const MUTED = '#686860'
const RULE = '#D8D5CC'

// The default archive timezone is close enough for a label; the page itself uses the stored one.
const firstEditionOpen = () => isEditionOpen(FIRST_EDITION, new Date(), 'America/Los_Angeles')

const SECTIONS = [['home', 'Home'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly'], ['lifetime', 'Lifetime'], ['eras', 'Eras'], ['observatory', 'Observatory']] as const

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden>
      <circle cx="63" cy="50" r="27" fill={INK} />
      <circle cx="63" cy="50" r="19" fill="none" stroke={IVORY} strokeWidth="1.5" />
      <rect x="10" y="20" width="57" height="60" fill={INK} stroke={IVORY} strokeWidth="2" />
      <rect x="18" y="28" width="41" height="44" fill="none" stroke={IVORY} strokeWidth="1.2" />
      <path d="M28 39 H49 M38.5 39 V62" fill="none" stroke={IVORY} strokeWidth="3.8" strokeLinecap="butt" />
    </svg>
  )
}

/** The masthead and main navigation. `children`: controls for the open page, such as the period arrows. */
export function Masthead({ current, issue, children }: { current: string; issue: string; children?: ReactNode }) {
  return (
    <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '22px 0 18px', borderBottom: `1px solid ${INK}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <Link href="/" aria-label="Tay Music DB, home" style={{ display: 'flex', alignItems: 'center', gap: 12, color: INK }}>
          <BrandMark />
          <div>
            <div style={{ fontFamily: 'var(--serif)', fontSize: 22, fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1 }}>Tay Music DB</div>
            <div style={{ fontSize: 10, letterSpacing: '0.16em', color: MUTED, marginTop: 4, minHeight: 15 }}>{issue}</div>
          </div>
        </Link>
        <Link href="/about" aria-current={current === 'about' ? 'page' : undefined} style={{ flex: 'none', padding: '5px 11px', border: `1px solid ${current === 'about' ? INK : RULE}`, fontSize: 12, lineHeight: 1.3, color: current === 'about' ? INK : MUTED }}>About</Link>
      </div>
      <nav aria-label="Main" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 24px', fontSize: 13 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px' }}>
          {SECTIONS.map(([id, name]) => (
            <Link key={id} href={id === 'home' ? '/' : `/${id}`} aria-current={id === current ? 'page' : undefined} style={id === current
              ? { fontWeight: 600, borderBottom: `1px solid ${INK}`, paddingBottom: 2 }
              : { color: MUTED }}>{name}{id === 'yearly' && !firstEditionOpen() && <span style={{ fontSize: 10, letterSpacing: '0.08em', fontWeight: 400 }}> · FROM FEB {FIRST_EDITION}</span>}</Link>
          ))}
        </div>
        {children}
      </nav>
    </header>
  )
}
