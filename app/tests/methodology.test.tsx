import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { readable, type Evaluations } from '@/analytics/site/observatory/evaluations'
import MethodologyPage from '@/app/methodology/page'
import { NOTES, STATUS, WITHOUT_RESULTS } from '@/app/methodology/notes'
import { buildResults, statesResults } from '@/app/methodology/results'
import { SAMPLE } from '@/app/observatory/preview/sample'
import { COMMUNITY_COLORS } from '@/app/observatory/parts'
import { STUDIES } from '@/app/observatory/studies'
import Home from '@/app/page'
import { Plot } from '@/app/research/Plot'
import { Results } from '@/app/research/Results'
import { THEME } from '@/app/research/theme'

// Invented numbers: the real file is private
const evaluations: Evaluations = {
  schema_version: 1, generated_at: '2030-01-08T10:00:00Z',
  eras: { points: [{ date: '2028-01-01', d60: 0.2, d90: 0.25, d120: 0.3 }, { date: '2028-02-01', d60: 0.4, d90: 0.45, d120: 0.42 }, { date: '2028-03-01', d60: 0.1, d90: 0.12, d120: 0.2 }], agreement: { d60: 0.9, d120: 0.95 }, beyond_chance: { dates: 2, of: 3 }, period: ['2028-01-01', '2028-03-01'] },
  obsession: { seen_weeks: 2, weeks: [0, 1, 2, 3].map(k => ({ day: 7 * k, observed: 1 / (1 + k), predicted: 0.9 / (1 + k), low: k < 2 ? null : 0.1, high: k < 2 ? null : 0.6, each: [0.1, 0.5] })), errors: { model: 2, average: 5, 'last week': 3, 'half of last week': 2.5 }, inside_range: 0.8, tested: 20, period: ['2028-01-03', '2029-01-01'] },
  forecast: { months: [2, 3, 4].map(m => ({ month: m, model: 0.2 / m, daily_average: 0.4 / m, seasonal: m === 3 ? 0.01 : 0.3, last_8_weeks: 0.3 / m })), errors: { model: 0.08, daily_average: 0.2, seasonal: 0.15, last_8_weeks: 0.12 }, inside_range: 0.75, tested: 6, years: [2028, 2029], until: '2029-12-31' },
}
const file = vi.hoisted(() => ({ now: null as unknown }))
vi.mock('@/analytics/site/observatory/evaluations', async load => ({ ...await load<object>(), loadEvaluations: async () => file.now }))
vi.mock('@/analytics/site/observatory/store', async load => ({ ...await load<object>(), loadResult: async () => file.now && states }))
const states = vi.hoisted(() => ({}) as Envelope<'listening_states'>)
Object.assign(states, SAMPLE.listening_states, { validation: { passed: true, checks: [['Same states from other starting points', 0.8], ['Unseen weeks: gain over one average state', 0.7], ['Unseen weeks: gain over ignoring their order', 0.3], ['Separate stays of the rarest state', 3]].map(([name, value]) => ({ name, value, required: 0, passed: true })) } })
const RESULTS = { ...buildResults(evaluations), states: statesResults(states) }
const render = async (e: Evaluations | null) => { file.now = e; return renderToStaticMarkup(await MethodologyPage()) }
const html = await render(evaluations)

describe('the methodology page', () => {
  it('has a section and a link in the contents for every note', () => {
    for (const n of NOTES) {
      expect(html).toContain(`<section id="${n.id}"`)
      expect(html).toContain(`href="#${n.id}"`)
      expect(html).toContain(`href="${n.feature.href}"`)
    }
    expect(html).not.toContain('katex-error')
  })

  it('uses the anchors the Observatory links to', () => {
    for (const x of STUDIES) expect(NOTES.find(n => n.id === x.anchor)?.title).toBe(x.title)
  })

  it('names code that exists, and calls a model proposed exactly when it is only a placeholder', () => {
    for (const n of NOTES) {
      for (const f of n.source) expect(existsSync(f), f).toBe(true)
      const placeholder = n.source.some(f => readFileSync(f, 'utf8').includes('PLACEHOLDER: documents the design'))
      if (n.status !== 'unpublished') expect(placeholder, n.id).toBe(n.status === 'proposed')
    }
    expect(html.split(STATUS.proposed.meaning)).toHaveLength(NOTES.filter(n => n.status === 'proposed').length + 1)
  })

  it('says that results are to come wherever there are none', () => {
    expect(html.split('Results forthcoming.')).toHaveLength(NOTES.filter(n => !WITHOUT_RESULTS.includes(n.id) && !RESULTS[n.id]).length + 1)
  })

  it('has no results for the data and eras notes, and none at all without a file', async () => {
    const section = (page: string, id: string) => page.split(`<section id="${id}"`)[1].split('</section>')[0]
    for (const id of ['data', 'eras']) expect(section(html, id)).not.toMatch(/Results/)
    expect((await render(null)).split('Results forthcoming.')).toHaveLength(NOTES.length - 1)
    expect(readable({ schema_version: 1, eras: evaluations.eras })).toBeNull()
  })

  it('draws a figure for each evaluated model, and concludes from the numbers', () => {
    for (const q of ['Can we predict the decline', 'How early can we accurately predict']) expect(html).toContain(q)
    expect(html).not.toMatch(/NaN|undefined|Infinity/)
    expect(html).toContain('in March, repeating last year')
    expect(html).toContain('20% below that of the best simple guess')
    const worse = structuredClone(evaluations)
    worse.obsession.errors.model = 3
    worse.forecast.errors.model = 0.3
    const text = buildResults(worse)
    expect(text.obsession!.interpretation).toMatch(/^Not better/)
    expect(text.forecast!.interpretation).toMatch(/^The model does not beat the last eight weeks/)
  })

  it('shows how states follow each other, with the chances of the published model', () => {
    const section = html.split('<section id="states"')[1].split('</section>')[0]
    const { transitions } = states.result
    for (const p of transitions.flat()) expect(section).toContain(`>${Math.round(p * 100)}%</text>`)
    expect(section).toContain('What kind of week comes next?')
    expect(section).toContain('+0.40')
    const worse = structuredClone(states)
    worse.validation.checks[2].value = -0.1
    expect(statesResults(worse)!.interpretation).toContain('does not help')
    expect(statesResults({ ...states, validation: { passed: true, checks: [] } })).toBeUndefined()
    expect(statesResults(null)).toBeUndefined()
  })

  it('is reached from the homepage, between the flowchart and the footer, but not from the navigation', () => {
    const home = renderToStaticMarkup(<Home />)
    const at = ['Updated daily.', 'Beyond the numbers.', 'href="/methodology"', '<footer'].map(x => home.indexOf(x))
    expect(at.every(i => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    expect(home.match(/<nav[\s\S]*?<\/nav>/)![0]).not.toContain('methodology')
  })
})

describe('research figures', () => {
  it('take their colours from the site', () => {
    const css = readFileSync('app/globals.css', 'utf8')
    for (const [name, value] of [['ivory', THEME.background], ['ink', THEME.ink], ['muted', THEME.muted], ['rule', THEME.rule]]) expect(css).toMatch(new RegExp(`--${name}:\\s*${value};`))
    expect(THEME.categorical).toEqual(COMMUNITY_COLORS)
  })

  it('show every part of a published result', () => {
    const axis = { domain: [0, 2] as [number, number], ticks: [0, 1, 2], label: 'Axis' }
    const out = renderToStaticMarkup(<Results results={{
      figure: <Plot title="Test figure" summary="A test" x={axis} y={axis} legend={[{ name: 'Seen', color: THEME.roles.observed }, { name: 'Range', color: THEME.roles.model, mark: 'band' }]}>{({ x, y }) => <circle cx={x(1)} cy={y(1)} r={3} />}</Plot>,
      metrics: [{ label: 'Metric', value: '1', note: 'note' }],
      comparison: { measure: 'Error', columns: ['Total'], rows: [{ name: 'Model', values: ['1'], model: true }, { name: 'Baseline', values: ['2'] }] },
      interpretation: 'What it means.', evaluation: { data: 'Test data', period: '2030' }, model: { version: '1', updated: '1 January 2030' },
    }} />)
    for (const x of ['Metric', 'Test figure', 'Seen', 'Range', '<circle', 'Baseline', 'What it means.', 'Test data, 2030', 'version 1']) expect(out).toContain(x)
    expect(out).not.toMatch(/NaN|forthcoming/)
  })
})
