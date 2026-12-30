import Link from 'next/link'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { NOTES } from '@/app/methodology/notes'
import { day, num } from '@/app/observatory/parts'
import { Row } from '@/app/observatory/StudyPage'
import { DriftFigure } from './DriftFigure'
import { TypicalTable } from './TypicalTable'
import { driftNote } from './words'
import o from '@/app/observatory/observatory.module.css'

const long = (d: string) => day(d, { day: 'numeric', month: 'long', year: 'numeric' })

export function BehindTheModel({ envelope: e }: { envelope: Envelope<'listening_states'> }) {
  const d = e.result.definition, note = NOTES.find(n => n.id === 'states')!, two = (v: number) => v.toFixed(2)
  const updated = new Date(e.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Los_Angeles' })
  return (
    <>
      <Row title="What each archetype looks like">
        <p>No session is put into a state. Each one is compared with four reference points, and gets more of an archetype the more it resembles it. This is what sessions with more than half of one archetype were like, next to my average session.</p>
        <TypicalTable result={e.result} />
      </Row>
      <Row title="How one session gets its weights"><p>A session with many songs I had never played moves toward Discovery. One full of this week’s songs moves toward Rotation. Few artists and songs in album order pull it toward Immersion, and many different artists, already known but not on repeat, toward Selection. Most sessions do a bit of several, so their weights are split: a whole album by an artist I had never played is part Discovery, part Immersion.</p></Row>
      <Row title="Sessions"><p>A session is music without a silence of more than half an hour. It needs five plays to say anything about habits. The first 90 days of the archive only teach the model what was already familiar.</p></Row>
      <Row title="Measurements">
        <p>The seven rows of the table above describe how a session was heard, never who was playing. All of them can be made alike from Spotify’s own history and from the live record, so old and new sessions are measured with the same yardstick.</p>
      </Row>
      <Row title="Archetypes and mixtures"><p>Archetypal analysis looks for a few extremes such that every session can be described as a mixture of them. The weights of a session are the mixture that comes nearest to it, and add up to 100%. A year is the plain average over its sessions.</p><p style={{ marginTop: 12 }}><Link href="/methodology#states" className={o.link}>The full research note, with formulas</Link></p></Row>
      <Row title="Five checks">
        <table className={o.rankings}>
          <thead><tr><th scope="col" /><th scope="col">Check</th><th scope="col">Score</th><th scope="col">Needs</th></tr></thead>
          <tbody>{e.validation.checks.map((c, i) => <tr key={c.name}><td>{i + 1}</td><td>{c.name}<small>{c.passed ? 'Passed' : 'Not passed'}</small></td><td>{two(c.value)}</td><td>{two(c.required)}</td></tr>)}</tbody>
        </table>
      </Row>
      <Row title={`Version ${d.version}, ${d.provisional ? 'provisional' : 'frozen'}`}>
        <p>Learned from {num(d.sessions)} sessions between {long(d.learned_from)} and {long(d.learned_until)}. Last updated {updated}. {d.provisional
          ? 'The archetypes are still learned again with every update, so all figures can move slightly. After the end of the reference period they are frozen.'
          : 'The archetypes are frozen: new sessions are measured against them, and finished years do not change.'} A new version is only made on purpose. It then recalculates every year.</p>
      </Row>
      <Row title="Watching for new behavior">
        <DriftFigure quarters={e.result.quarters} until={d.learned_until} />
        <p style={{ marginTop: 16 }}>{driftNote(e.result)} One alarm is a reason to look, two in a row are a reason for a new version. In a replay with older data, a new behavior in one session out of ten was always noticed; one in twenty usually was not.</p>
      </Row>
      <Row title="Limitations"><p>{note.limitations}</p></Row>
    </>
  )
}
