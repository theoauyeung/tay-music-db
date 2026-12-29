import type { ReactNode } from 'react'
import Link from 'next/link'
import { Masthead } from '@/app/components/Masthead'
import { StudyNav } from '@/app/observatory/StudyNav'
import s from '@/app/observatory/observatory.module.css'

// All pages here are prepared ahead and renewed in the background, so that nobody waits for them
export const revalidate = 3600

export default function ObservatoryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="ed-wrap">
      <Masthead current="observatory" issue="THE OBSERVATORY" />
      <StudyNav />
      <main>{children}</main>
      <footer className={s.foot}><p><Link href="/observatory/preview" className={s.link}>Design preview with sample data</Link></p></footer>
    </div>
  )
}
