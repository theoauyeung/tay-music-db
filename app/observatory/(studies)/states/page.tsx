import { readResult } from '@/analytics/site/observatory/store'
import { StudyPage, studyMetadata } from '@/app/observatory/StudyPage'
import { studyOf } from '@/app/observatory/studies'
import { StatesView } from './StatesView'

const study = studyOf('states')
export const metadata = studyMetadata(study)

export default async function StatesPage() {
  const e = await readResult('listening_states')
  return (
    <StudyPage study={study} envelope={e} headline={{ title: 'The ways I listen.', line: 'An anatomy of musical engagement.' }}>
      {e && <StatesView result={e.result} />}
    </StudyPage>
  )
}
