import type { Feature, Results } from '@/analytics/site/observatory/schemas'
import { ForecastView } from './(studies)/forecast/ForecastView'
import { ObsessionView } from './(studies)/obsession/ObsessionView'
import { StatesView } from './(studies)/states/StatesView'
import { UniverseView } from './(studies)/universe/UniverseView'

/** The finished form of a study, or null when it has no result. The study pages and the preview both draw from here. */
export function studyResult(feature: Feature, results: Results) {
  if (feature === 'obsession_analysis') {
    const e = results.obsession_analysis
    return e ? <ObsessionView result={e.result} end={e.data_end} checks={e.validation.checks} /> : null
  }
  if (feature === 'musical_universe') return results.musical_universe ? <UniverseView result={results.musical_universe.result} /> : null
  if (feature === 'wrapped_forecast') return results.wrapped_forecast ? <ForecastView result={results.wrapped_forecast.result} /> : null
  return results.listening_states ? <StatesView result={results.listening_states.result} explorer={!results.listening_states.simulated} /> : null
}
