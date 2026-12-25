import Link from 'next/link'
import { BrandMark, Masthead } from '@/app/components/Masthead'
import { PhotoCredits } from '@/app/components/PhotoCredits'
import { Flowchart } from './home/Flowchart'
import { VinylReveal } from './home/VinylReveal'
import s from './home/home.module.css'

// Nothing here comes from the database. The hourly refresh is for the masthead, which says when Yearly opens.
export const revalidate = 3600

/** The cover of the project: no figures, no rankings. */
export default function Home() {
  return (
    <>
      <div className="ed-wrap" style={{ paddingBottom: 0 }}>
        <Masthead current="home" issue="A PERSONAL ARCHIVE" />
        <section className={s.intro}>
          <BrandMark size={128} />
          <h1>Tay Music DB.</h1>
          <p className={s.tagline}>A personal archive of a life in music.</p>
          <p className={s.about}>An ongoing record of my listening habits, musical discoveries and evolving taste, automatically collected and transformed into a personal music database.</p>
          <Link href="/monthly" className={s.enter}>Explore the Archive</Link>
        </section>
      </div>
      <VinylReveal />
      <div className="ed-wrap">
        <Flowchart />
        <section className={s.research} aria-labelledby="research-title">
          <p className={s.researchLabel}>RESEARCH &amp; METHODOLOGY</p>
          <h2 id="research-title">Beyond the numbers.</h2>
          <p>Explore the statistical methods, models and validation behind the insights presented throughout Tay Music DB.</p>
          <Link href="/methodology" className={s.enter}>Explore the methodology</Link>
        </section>
        <footer className={s.foot}>A personal project by Theo Au-Yeung · Est. December 2026<br /><PhotoCredits /></footer>
      </div>
    </>
  )
}
