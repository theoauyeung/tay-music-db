import Image from 'next/image'
import Link from 'next/link'
import { Masthead } from '@/app/components/Masthead'
import type { Collection } from '@/data/hundred/collection'
import { mainArtists } from '@/data/hundred/numbers'
import { Chart } from './Chart'
import { ME } from './me'
import { Numbers } from './Numbers'
import s from './about.module.css'

const day = (at: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Los_Angeles' }).format(new Date(at))

export function About({ collection, years = {} }: { collection: Collection | null; years?: Record<string, number | null> }) {
  return (
    <div className="ed-wrap">
      <Masthead current="about" issue="ABOUT" />

      <section className={s.me}>
        <div className={s.photo}>
          {ME.photo && <Image src={ME.photo} alt={ME.name} fill sizes="240px" priority />}
        </div>
        <div className={s.words}>
          <h1>{ME.name}</h1>
          {ME.biography.map(p => <p key={p}>{p}</p>)}
        </div>
      </section>

      <Numbers entries={collection?.entries ?? []} years={years} />

      <section className={s.hundred} aria-labelledby="hundred">
        <header>
          <h2 id="hundred">The definitive hundred.</h2>
          <p className={s.subtitle}>An ever-evolving personal ranking.</p>
          {collection && <p className={s.updated}>Last updated {day(collection.published_at)}</p>}
        </header>
        {collection?.entries.length
          ? <Chart entries={collection.entries} artists={mainArtists(collection.entries.map(e => e.artist))} />
          : <p className={s.empty}>The list is still being written.</p>}
      </section>

      <footer className={s.foot}><Link href="/about/edit" rel="nofollow" prefetch={false}>Edit collection</Link></footer>
    </div>
  )
}
