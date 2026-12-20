import type { Feature } from '@/analytics/site/observatory/schemas'

export interface Study { feature: Feature; anchor: string; title: string; question: string; reveals: string; why: string }

/** The four studies, in page order. */
export const STUDIES: Study[] = [
  {
    feature: 'obsession_analysis', anchor: 'obsession', title: 'Anatomy of an Obsession',
    question: 'How does a song take over, and how long until it lets go?',
    reveals: 'Each obsession followed from first play to peak to decline, with its half-life: the time it takes for listening to fall by half. Past obsessions stay in an archive, so a new one can be compared with those before it.',
    why: 'A decline can only be measured once it has happened. The model needs songs that have risen and faded, and enough ordinary weeks around them to tell an obsession from a busy week.',
  },
  {
    feature: 'musical_universe', anchor: 'universe', title: 'Musical Universe',
    question: 'Which artists belong together, and what connects them?',
    reveals: 'A map of every regular artist, drawn three ways: who has recorded together, who is played in the same sitting, and who sounds alike. Groups emerge from the connections instead of from genre labels.',
    why: 'Two artists played back to back once is coincidence. A connection needs to repeat over many sessions, and a group needs enough regular artists to be more than a handful of favourites.',
  },
  {
    feature: 'wrapped_forecast', anchor: 'forecast', title: 'Wrapped Forecast',
    question: 'Where will the year end?',
    reveals: 'The likely total for the year, the final rankings, and each artist’s chance of finishing first. Every figure comes with a range, and past forecasts are kept to show how well they held up.',
    why: 'A forecast has to know what a whole year looks like, including summers and holidays. It also has to be tested on months that are already over before it can be trusted with one that is not.',
  },
  {
    feature: 'listening_states', anchor: 'states', title: 'Listening States',
    question: 'What are the recurring ways of listening?',
    reveals: 'The handful of modes that listening keeps returning to, when each was in force, how long it tends to last, and what usually follows. The states are found in the data and named only afterwards.',
    why: 'Each week counts as one observation, so a pattern needs to come back several times before it is a state and not just a week. The first weeks also overstate discovery, because in a new archive every artist is new.',
  },
]
