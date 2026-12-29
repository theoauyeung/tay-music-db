import { readResult } from '@/analytics/site/observatory/store'
import { num } from '@/app/observatory/parts'
import { Findings, StudyPage, studyMetadata } from '@/app/observatory/StudyPage'
import { studyOf } from '@/app/observatory/studies'
import { ObsessionView } from './ObsessionView'

const study = studyOf('obsession')
export const metadata = studyMetadata(study)

export default async function ObsessionPage() {
  const e = await readResult('obsession_analysis')
  const all = e?.result.episodes ?? []
  const songs = all.filter(x => x.entity_type === 'track')
  const biggest = [...songs].sort((a, b) => b.total_plays - a.total_plays)[0]
  const returned = all.filter(x => x.resurgences.length).length
  return (
    <StudyPage study={study} envelope={e}>
      {all.length > 0 && <Findings items={[
        { label: 'Obsessions found', value: num(all.length), note: `${num(songs.length)} with songs, ${num(all.length - songs.length)} with artists` },
        { label: 'Still going', value: num(all.filter(x => !x.ended_on).length), note: 'not yet faded' },
        { label: 'Came back', value: num(returned), note: 'returned after a decline, before they ended' },
        ...(biggest ? [{ label: 'Biggest with a song', value: biggest.name, note: `${biggest.artist_name}, ${num(biggest.total_plays)} plays` }] : []),
      ]} />}
      {e && <ObsessionView result={e.result} end={e.data_end} checks={e.validation.checks} />}
    </StudyPage>
  )
}
