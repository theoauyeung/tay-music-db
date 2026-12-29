import { readResult } from '@/analytics/site/observatory/store'
import { StudyPage, studyMetadata } from '@/app/observatory/StudyPage'
import { studyOf } from '@/app/observatory/studies'
import { ForecastView } from './ForecastView'

const study = studyOf('forecast')
export const metadata = studyMetadata(study)

/** The view opens with its own headline: the projected total. */
export default async function ForecastPage() {
  const e = await readResult('wrapped_forecast')
  return <StudyPage study={study} envelope={e}>{e && <ForecastView result={e.result} />}</StudyPage>
}
