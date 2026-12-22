import type { AnnualEdition } from '@/analytics/site/annual/load'
import { Artwork } from '@/app/components/Artwork'
import { fmtDay, num, plural, SectionHead } from '@/app/components/editorial'
import { displayTitle } from '@/app/components/titles'
import s from './yearly.module.css'

type Moment = AnnualEdition['milestones'][number]
const date = (d: string) => fmtDay(d, { day: 'numeric', month: 'long' })

/** `name`: the headline is a title or a person, set smaller than a figure. */
function write(m: Moment): { label: string; headline: string; name?: boolean; text: string } {
  const song = m.trackName ? displayTitle(m.trackName) : ''
  switch (m.kind) {
    case 'biggest-day': return { label: 'BIGGEST DAY', headline: plural(m.value, 'play'), text: song ? `More than on any other day. ${song} by ${m.artistName} was played most.` : 'More than on any other day.' }
    case 'streak': return { label: 'LONGEST STREAK', headline: plural(m.value, 'day'), text: `Music every day until ${date(m.endDate!)}.` }
    case 'first-song': return { label: 'FIRST SONG OF THE YEAR', headline: song, name: true, text: `${m.artistName} opened the year.` }
    case 'repeat': return { label: 'MOST REPEATED IN A DAY', headline: `${num(m.value)} times`, text: `${song} by ${m.artistName}, in a single day.` }
    case 'comeback': return { label: 'BIGGEST COMEBACK', headline: m.artistName!, name: true, text: `Back after ${plural(m.daysAway!, 'day')} away, with ${plural(m.value, 'play')} in the month that followed.` }
    case 'new-artist': return { label: 'NEW TO THE ARCHIVE', headline: m.artistName!, name: true, text: `First appeared here on this day. ${plural(m.value, 'play')} since.` }
    case 'total': return { label: 'A ROUND NUMBER', headline: `Play ${num(m.value)}`, text: `Reached with ${song} by ${m.artistName}.` }
  }
}

export function Moments({ moments }: { moments: Moment[] }) {
  if (!moments.length) return null
  return (
    <section className={s.section}>
      <SectionHead title="A Few Memorable Moments" />
      <ol className={s.moments}>
        {moments.map(m => {
          const w = write(m)
          return (
            <li key={m.kind}>
              <Artwork src={m.imageUrl} alt={m.imageKind === 'artist' ? m.artistName ?? '' : ''} kind={m.imageKind} size={88} />
              <div>
                <div className={s.momentLabel}>{w.label}</div>
                <div className={w.name ? s.momentName : s.momentFigure}>{w.headline}</div>
                <div className={s.momentDate}>{date(m.date)}{m.endDate ? ` – ${date(m.endDate)}` : ''}</div>
                <p>{w.text}</p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
