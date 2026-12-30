import type { Evaluations } from '@/analytics/site/observatory/evaluations'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { TypicalTable } from '@/app/observatory/(studies)/states/TypicalTable'
import type { ResearchResults } from '@/app/research/Results'
import { BacktestFigure, DeclineFigure } from './figures'
import type { NoteId } from './notes'

const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`
const day = (d: string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const dated = (moment: string) => new Date(moment).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Los_Angeles' })
const month = (d: string) => new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "June, July and August" */
const list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`)

/**
 * Published evaluations by research note, from the file analytics/models/evaluate.py makes.
 * A note without one says that its results are forthcoming. The sentences are built from the
 * numbers, so that a new evaluation cannot leave an old conclusion standing.
 */
export function buildResults(e: Evaluations | null): Partial<Record<NoteId, ResearchResults>> {
  if (!e) return {}
  const { obsession: o, forecast: f } = e
  const model = { version: '1', updated: dated(e.generated_at) }

  const lead = 1 - o.errors.model / o.errors['half of last week']
  const hidden = o.weeks.slice(o.seen_weeks)
  const bias = hidden.reduce((s, w) => s + w.observed - w.predicted, 0) / hidden.length

  const RIVALS = [['daily_average', 'the daily average'], ['seasonal', 'last year’s same weeks'], ['last_8_weeks', 'the last eight weeks']] as const
  const settled = f.months.find((m, i) => f.months.slice(i).every(x => x.model < 0.1))
  const beaten = f.months.filter(m => m.seasonal < m.model).map(m => MONTHS[m.month - 1])
  const best = RIVALS.reduce((a, b) => (f.errors[b[0]] < f.errors[a[0]] ? b : a))

  return {
    obsession: {
      figure: <DeclineFigure weeks={o.weeks} seen={o.seen_weeks} />,
      metrics: [
        { label: 'Average error', value: o.errors.model.toFixed(1), note: 'plays per week, over the four hidden weeks' },
        { label: 'Inside the 80% range', value: pct(o.inside_range), note: 'of hidden weeks; the range comes from errors on the other obsessions' },
        { label: 'Obsessions tested', value: String(o.tested), note: 'songs and artists' },
      ],
      comparison: {
        measure: 'Average error on hidden weeks, in plays per week. Lower is better.', columns: ['Error'],
        rows: [
          { name: 'Power-law fade', values: [o.errors.model.toFixed(2)], model: true },
          { name: 'Half of last week', values: [o.errors['half of last week'].toFixed(2)] },
          { name: 'Same as last week', values: [o.errors['last week'].toFixed(2)] },
          { name: 'Average so far', values: [o.errors.average.toFixed(2)] },
        ],
      },
      interpretation: `${lead > 0 ? `On average, yes. The error is ${pct(lead)} below that of the best simple guess, half of last week.` : 'Not better than a simple guess: half of last week does at least as well.'} Single obsessions vary far more than the average, which is why the range is wide.${Math.abs(bias) >= 0.02 ? ` The curve also runs a little ${bias > 0 ? 'low: obsessions linger longer' : 'high: obsessions end sooner'} than it expects.` : ''}`,
      evaluation: { data: `${o.tested} obsessions, three weeks seen and four predicted`, period: `peaks from ${month(o.period[0])} to ${month(o.period[1])}` },
      model,
    },
    forecast: {
      figure: <BacktestFigure months={f.months} />,
      metrics: [
        { label: 'Average error', value: pct(f.errors.model, 1), note: 'of the year’s total, over all months' },
        ...(settled ? [{ label: 'Within 10% from', value: MONTHS[settled.month - 1], note: 'and in every later month' }] : []),
        { label: 'Inside the 80% range', value: pct(f.inside_range), note: `of ${f.tested} forecasts` },
      ],
      comparison: {
        measure: 'Average error in the year’s total, over the same forecasts. Lower is better.', columns: ['Error'],
        rows: [{ name: 'Simulated weeks', values: [pct(f.errors.model, 1)], model: true }, ...RIVALS.map(([k, name]) => ({ name: name[0].toUpperCase() + name.slice(1), values: [pct(f.errors[k], 1)] }))],
      },
      interpretation: `${f.errors.model < f.errors[best[0]] ? `The model has the lowest average error; the closest simple guess is ${best[1]}.` : `The model does not beat ${best[1]} on average.`}${beaten.length ? ` It does not win everywhere: in ${list(beaten)}, repeating last year’s same weeks came closer.` : ''} Two years are very little evidence, so the order could change.`,
      evaluation: { data: 'total minutes, forecast on the first of each month from February', period: `${f.years[0]} and ${f.years[1]}, the latter up to ${day(f.until)}` },
      model: { ...model, version: '2' }, // 2: songs in plays; the total is forecast as before
    },
  }
}

/** Listening States brings its own evaluation: the checks its published result had to pass. */
export function statesResults(e: Envelope<'listening_states'> | null | undefined): ResearchResults | undefined {
  const value = (name: string) => e?.validation.checks.find(c => c.name === name)?.value
  const halves = value('Same archetypes from separate halves of the weeks'), ordinary = value('Same archetypes without the most unusual sessions')
  const told = value('A hidden feature told in unseen weeks'), factors = value('Three factors see the same differences')
  if (!e || halves == null || ordinary == null || told == null || factors == null) return undefined
  const { definition: d, periods } = e.result, all = periods.find(p => p.id === 'all')!
  return {
    figure: <TypicalTable result={e.result} />,
    metrics: [
      { label: 'Agreement between halves', value: halves.toFixed(2), note: 'for the archetype that agrees least; 1 is identical' },
      { label: 'Hidden feature told', value: pct(told), note: 'of its variation, in weeks the model had not seen; the average explains none' },
      { label: 'Seen by three factors', value: pct(factors), note: 'of the archetype they explain least' },
    ],
    interpretation: `Archetypes learned from separate halves of the weeks give sessions ${halves >= 0.9 ? 'nearly the same' : 'similar'} weights, and leaving out the most unusual sessions ${ordinary >= 0.9 ? 'changes little' : 'changes them somewhat'}. The other measurements tell a hidden one ${told >= 0.6 ? 'well' : 'only in part'}, so the archetypes keep the main lines of a session and lose detail. In ${pct(all.mixed)} of sessions no archetype has more than half of the weight, which is why sessions are described as mixtures and not sorted into types.`,
    evaluation: { data: `${d.sessions.toLocaleString('en-US')} sessions, tested on weeks left out in turn`, period: `${day(d.learned_from)} to ${day(d.learned_until)}` },
    model: { version: `${d.version}${d.provisional ? ' (provisional)' : ''}`, updated: dated(e.generated_at) },
  }
}
