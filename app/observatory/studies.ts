import type { Feature } from '@/analytics/site/observatory/schemas'

export interface Study {
  feature: Feature
  /** Its address, /observatory/<anchor>, and its place on /methodology and /observatory/preview. */
  anchor: 'obsession' | 'universe' | 'forecast' | 'states'
  title: string
  /** In the navigation: [left out on a phone, name]. */
  short: [string, string]
  field: string
  summary: string
  reveals: string
  why: string
}

export const pathOf = (study: Study) => `/observatory/${study.anchor}`
export const methodOf = (study: Study) => `${pathOf(study)}/method`
export const numberOf = (study: Study) => String(STUDIES.indexOf(study) + 1).padStart(2, '0')
export const studyOf = (anchor: Study['anchor']) => STUDIES.find(x => x.anchor === anchor)!

/** The four studies, in order. The first is the featured one on the overview. Their research questions are in the notes of the methodology page. */
export const STUDIES: Study[] = [
  {
    feature: 'wrapped_forecast', anchor: 'forecast', title: 'Year-End Forecast',
    short: ['', 'Forecast'], field: 'Probabilistic Forecasting',
    summary: 'Projects year-end listening totals and rankings while accounting for uncertainty and evolving musical preferences.',
    reveals: 'The likely total for the year, the final rankings, and each artist’s chance of finishing first. Every figure comes with a range, and past forecasts are kept to show how well they held up.',
    why: 'A forecast has to know what a whole year looks like, including summers and holidays. It also has to be tested on months that are already over before it can be trusted with one that is not.',
  },
  {
    feature: 'obsession_analysis', anchor: 'obsession', title: 'Anatomy of an Obsession',
    short: ['', 'Obsession'], field: 'Temporal Dynamics',
    summary: 'Investigates the emergence, persistence, decline and resurgence of musical fixations.',
    reveals: 'Each obsession followed from first play to peak to decline, with its half-life: the time it takes for listening to fall by half. Past obsessions stay in an archive, so a new one can be compared with those before it.',
    why: 'A decline can only be measured once it has happened. The model needs songs that have risen and faded, and enough ordinary weeks around them to tell an obsession from a busy week.',
  },
  {
    feature: 'musical_universe', anchor: 'universe', title: 'Musical Universe',
    short: ['Musical ', 'Universe'], field: 'Network Science',
    summary: 'Identifies relationships and communities among artists based on listening behavior.',
    reveals: 'A map of every regular artist, drawn three ways: who has recorded together, who is played in the same sitting, and who sounds alike. Groups emerge from the connections instead of from genre labels.',
    why: 'Two artists played back to back once is coincidence. A connection needs to repeat over many sessions, and a group needs enough regular artists to be more than a handful of favourites.',
  },
  {
    feature: 'listening_states', anchor: 'states', title: 'Listening States',
    short: ['Listening ', 'States'], field: 'Behavioral Analysis',
    summary: 'Describes every listening session as a mixture of four ways of engaging with music, and follows how the mixture changes over the years.',
    reveals: 'Four reference points along a continuous spectrum of listening behavior, how much of each is in every session, and how the mixture changes from year to year.',
    why: 'The reference points come from hundreds of sessions, and have to be the same when half of the weeks are left out. The first three months only teach the model what is already known, because in a new archive every artist is new.',
  },
]
