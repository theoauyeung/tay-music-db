import { existsSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MethodologyPage from '@/app/methodology/page'
import { NOTES, STATUS } from '@/app/methodology/notes'
import { RESULTS } from '@/app/methodology/results'
import { COMMUNITY_COLORS } from '@/app/observatory/parts'
import { STUDIES } from '@/app/observatory/studies'
import Home from '@/app/page'
import { Plot } from '@/app/research/Plot'
import { Results } from '@/app/research/Results'
import { THEME } from '@/app/research/theme'

const html = renderToStaticMarkup(<MethodologyPage />)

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
    expect(html.split('Results forthcoming.')).toHaveLength(NOTES.filter(n => !RESULTS[n.id]).length + 1)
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
