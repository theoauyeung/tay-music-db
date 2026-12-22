'use client'

import { useState } from 'react'
import { BASIS, STAGES, type Basis, type StageId } from './stages'
import s from './home.module.css'

const IDS = Object.keys(STAGES) as StageId[]

/** From one play to the pages of the archive. Pointing at a step, or tapping it, explains it. */
export function Flowchart() {
  const [open, setOpen] = useState<StageId>('spotify')

  const step = (id: StageId) => (
    <button
      type="button" className={s.step} style={{ gridArea: id }} data-id={id}
      aria-pressed={open === id} aria-controls="step-notes"
      onClick={() => setOpen(id)} onFocus={() => setOpen(id)}
      onPointerEnter={e => { if (e.pointerType === 'mouse') setOpen(id) }}
    >
      <b>{STAGES[id].name}</b>
      <span>{STAGES[id].note}</span>
    </button>
  )

  return (
    <section className={s.method} aria-labelledby="method-title">
      <h2 id="method-title">The Data Behind the Music</h2>
      <p className={s.hint}>How a song becomes part of the archive. Choose a step to read about it.</p>
      <div className={s.flow}>
        {step('spotify')}
        <Paths area="fork" across={['M0 50 C24 50 16 25 40 25', 'M0 50 C24 50 16 75 40 75']} down={['M50 0 C50 24 25 16 25 40', 'M50 0 C50 24 75 16 75 40']} />
        {step('direct')}
        {step('lastfm')}
        <Paths area="join" across={['M0 25 C24 25 16 50 40 50', 'M0 75 C24 75 16 50 40 50']} down={['M25 0 C25 24 50 16 50 40', 'M75 0 C75 24 50 16 50 40']} />
        {step('listenbrainz')}
        <i className={s.arrow} style={{ gridArea: 'a0' }} aria-hidden />
        {step('raw')}
        <i className={s.arrow} style={{ gridArea: 'a1' }} aria-hidden />
        {step('plays')}
        <i className={s.arrow} style={{ gridArea: 'a2' }} aria-hidden />
        {step('metadata')}
        <i className={`${s.arrow} ${s.arrowIn}`} style={{ gridArea: 'a4' }} aria-hidden />
        {step('storage')}
        <i className={s.arrow} style={{ gridArea: 'a3' }} aria-hidden />
        {step('pages')}
      </div>

      {/* All the notes share one cell, so the page does not move when they change */}
      <div id="step-notes" className={s.notes} aria-live="polite">
        {IDS.map(id => (
          <div key={id} data-open={id === open} data-note={id}>
            <header>
              <h3>{STAGES[id].name}</h3>
              <Mark basis={STAGES[id].basis} />
            </header>
            {STAGES[id].points.map(p => <div key={p.title}><h4>{p.title}</h4><p>{p.text}</p></div>)}
          </div>
        ))}
      </div>
      <p className={s.motto}>Automatically collected. Reconciled across sources. Enriched with music metadata. Updated daily.</p>
    </section>
  )
}

function Mark({ basis }: { basis: Basis }) {
  return <p className={s.mark} data-basis={basis}>{BASIS[basis].name}<span>, {BASIS[basis].meaning}</span></p>
}

/** The two routes parting and meeting: solid for the direct one, dashed for the one through Last.fm. */
function Paths({ area, across, down }: { area: string; across: string[]; down: string[] }) {
  return (
    <div className={s.paths} style={{ gridArea: area }} data-area={area} aria-hidden>
      <svg viewBox="0 0 40 100" preserveAspectRatio="none">{across.map((d, i) => <path key={d} d={d} strokeDasharray={i ? '4 4' : undefined} />)}</svg>
      <svg viewBox="0 0 100 40" preserveAspectRatio="none">{down.map((d, i) => <path key={d} d={d} strokeDasharray={i ? '4 4' : undefined} />)}</svg>
    </div>
  )
}
