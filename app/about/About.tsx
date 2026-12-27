import Image from 'next/image'
import Link from 'next/link'
import { Masthead } from '@/app/components/Masthead'
import { displayTitle, fullTitleHint } from '@/app/components/titles'
import { Picture } from '@/app/eras/Picture'
import type { Collection, Entry } from '@/data/hundred/collection'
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
          ? <ol className={s.chart}>{collection.entries.map(e => <li key={e.id}><Song entry={e} /></li>)}</ol>
          : <p className={s.empty}>The list is still being written.</p>}
      </section>

      <footer className={s.foot}><Link href="/about/edit" rel="nofollow" prefetch={false}>Edit collection</Link></footer>
    </div>
  )
}

function Song({ entry: e }: { entry: Entry }) {
  const row = <>
    <span className={s.rank}>{e.rank}</span>
    <Picture px={250} src={e.image} alt="" kind="album" size={52} />
    <span className={s.song}>
      <b title={fullTitleHint(e.title)}>{displayTitle(e.title)}</b>
      <small>{e.artist}<span className={s.inline}> · {e.album}</span></small>
    </span>
    <span className={s.album}>{e.album}</span>
  </>
  if (!e.note) return <div className={s.row}>{row}<span className={s.arrow} /></div>
  return (
    <details>
      <summary className={s.row}>
        {row}
        <svg className={s.arrow} viewBox="0 0 20 20" aria-hidden><path d="m5 8 5 5 5-5" /></svg>
      </summary>
      <p className={s.note}>{e.note}</p>
    </details>
  )
}
