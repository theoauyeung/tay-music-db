'use client'

import type { Chapter, EraArchive } from '@/analytics/site/eras/types'
import { quarterOf } from '@/analytics/site/eras/quarters'
import { fmtDay, num, SectionHead } from '@/app/components/editorial'
import { leader, mins, quarterName } from './format'
import { Picture } from './Picture'
import s from './eras.module.css'

export function Timeline({ archive, selected, onSelect }: { archive: EraArchive; selected: Chapter; onSelect: (id: string) => void }) {
  const { chapters } = archive
  const years = [...new Set(chapters.map(c => c.year))]
  const i = chapters.indexOf(selected)
  const openYear = (y: number) => {
    const inYear = chapters.filter(c => c.year === y)
    onSelect((inYear.find(c => c.quarter === selected.quarter) ?? inYear[inYear.length - 1]).id)
  }
  const step = (c: Chapter | undefined, name: string, arrow: string) => (
    <button type="button" className={s.arrow} disabled={!c} onClick={() => c && onSelect(c.id)} aria-label={c ? `${name} chapter: ${quarterName(c)}` : `No ${name.toLowerCase()} chapter`}>{arrow}</button>
  )
  return (
    <section className={s.section}>
      <SectionHead title="Explore the Timeline" size={36}>
        <div className={s.steps}>{step(chapters[i - 1], 'Previous', '←')}<span>Chapter {selected.number} of {chapters.length}</span>{step(chapters[i + 1], 'Next', '→')}</div>
      </SectionHead>
      <div className={s.years} role="group" aria-label="Year">
        {years.map(y => <button key={y} type="button" aria-pressed={y === selected.year} onClick={() => openYear(y)}>{y}</button>)}
      </div>
      <ol className={s.quarters}>
        {([1, 2, 3, 4] as const).map(q => {
          const id = `${selected.year}-q${q}`, name = quarterOf(id)!.name, c = chapters.find(x => x.id === id)
          if (!c) {
            const before = id < chapters[0].id
            return <li key={q} className={s.none}><div className={s.cover}><em>{before ? 'Before tracking began' : 'Still to come'}</em></div><b>{name}</b></li>
          }
          const lead = leader(c)
          return (
            <li key={q}>
              <button type="button" className={s.quarter} aria-pressed={c === selected} onClick={() => onSelect(c.id)}>
                <span className={s.cover}>
                  {c.status === 'empty' ? <em>No listening</em> : <Picture px={500} src={c.definingAlbum?.cover} alt={c.definingAlbum ? `${c.definingAlbum.title} cover` : c.title} kind="album" sizes="(max-width: 720px) 45vw, 270px" />}
                </span>
                <b>{name}</b>
                {c.status === 'partial' && <small>FROM {fmtDay(c.from, { day: 'numeric', month: 'long' }).toUpperCase()}</small>}
                {c.status === 'current' && <small>IN PROGRESS</small>}
                {lead && <span className="clip">{lead.name}</span>}
                {c.status !== 'empty' && <span className={s.quiet}>{num(mins(c.ms))} minutes</span>}
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
