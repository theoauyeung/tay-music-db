import { readResult } from '@/analytics/site/observatory/store'
import { num, pct } from '@/app/observatory/parts'
import { Findings, StudyPage, studyMetadata } from '@/app/observatory/StudyPage'
import { studyOf } from '@/app/observatory/studies'
import { UniverseView } from './UniverseView'

const study = studyOf('universe')
export const metadata = studyMetadata(study)

export default async function UniversePage() {
  const e = await readResult('musical_universe')
  const net = e?.result.networks.find(n => n.kind === 'session')
  const [first] = net?.communities ?? []
  const name = (id: string) => e?.result.artists.find(a => a.artist_id === id)?.name ?? id
  return (
    <StudyPage study={study} envelope={e}>
      {net && first && <Findings items={[
        { label: 'Artists on the map', value: num(net.nodes.length), note: 'with links to others played in the same sitting' },
        { label: 'Links', value: num(net.edges.length), note: 'met more often than chance explains' },
        { label: 'Largest group', value: first.label ?? `Around ${name(first.defining_artists[0])}`, note: `${pct(first.share_of_minutes)} of listening time` },
        { label: 'Four largest groups', value: pct(net.communities.reduce((sum, c) => sum + c.share_of_minutes, 0)), note: 'of listening time together' },
      ]} />}
      {e && <UniverseView result={e.result} />}
    </StudyPage>
  )
}
