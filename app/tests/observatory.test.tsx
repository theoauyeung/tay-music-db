import { readFileSync, writeFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SAMPLE } from '@/app/observatory/preview/sample'
import { studyResult } from '@/app/observatory/StudyResult'
import { STUDIES } from '@/app/observatory/studies'
import { publishable } from '@/analytics/site/observatory/schemas'

const FIXTURE = 'analytics/tests/fixtures/observatory-sample.json'
const json = JSON.stringify(SAMPLE, null, 1) + '\n'
if (process.env.UPDATE_SAMPLE) writeFileSync(FIXTURE, json)

describe('sample data', () => {
  it('matches the fixture the Python schemas are tested against', () => {
    expect(readFileSync(FIXTURE, 'utf8')).toBe(json)
  })

  it('can never appear on the live page, even if it claims to be validated', () => {
    for (const { feature } of STUDIES) {
      const e = SAMPLE[feature]
      expect(e.simulated).toBe(true)
      const validated = { ...e, validation: { passed: true, checks: [] } }
      expect(publishable(feature, validated)).toBeNull()
      expect(publishable(feature, { ...validated, simulated: false })).not.toBeNull()
      expect(publishable(feature, { ...e, simulated: false })).toBeNull()
    }
  })

  it('is consistent with itself', () => {
    const f = SAMPLE.wrapped_forecast.result
    expect(f.trajectory.every(p => (p.observed == null) !== (p.projected == null))).toBe(true)
    expect(f.number_one.reduce((s, a) => s + a.probability, 0)).toBeLessThanOrEqual(1)
    expect(f.rankings.artists.reduce((s, a) => s + a.projected_minutes.estimate, 0)).toBeLessThan(f.projected_minutes.estimate)
    for (const row of SAMPLE.listening_states.result.transitions) expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2)
    for (const e of SAMPLE.obsession_analysis.result.episodes) {
      expect(Math.max(...e.weekly.map(w => w.plays))).toBe(e.peak_plays)
      expect(e.weekly.some(w => w.week === e.peak_week)).toBe(true)
    }
    const ids = new Set(SAMPLE.musical_universe.result.artists.map(a => a.artist_id))
    for (const n of SAMPLE.musical_universe.result.networks) {
      expect(n.nodes.every(x => ids.has(x.artist_id) && x.x > 0 && x.x < 1 && x.y > 0 && x.y < 1)).toBe(true)
      expect(n.edges.every(x => ids.has(x.source) && ids.has(x.target))).toBe(true)
    }
  })
})

describe('studies', () => {
  it('draw the sample, and nothing without a result', () => {
    for (const { feature } of STUDIES) {
      expect(renderToStaticMarkup(studyResult(feature, SAMPLE)!)).toContain('<svg')
      expect(studyResult(feature, {})).toBeNull()
    }
  })

  it('cope with a result in which nothing was found', () => {
    const empty = { ...SAMPLE, obsession_analysis: { ...SAMPLE.obsession_analysis, result: { episodes: [] } }, musical_universe: { ...SAMPLE.musical_universe, result: { artists: [], networks: [] } } }
    expect(renderToStaticMarkup(studyResult('obsession_analysis', empty)!)).toContain('No obsessions')
    expect(renderToStaticMarkup(studyResult('musical_universe', empty)!)).toContain('No network')
  })
})

describe('the ranking of songs', () => {
  it('goes by plays wherever songs are listed, with no other choice', () => {
    for (const f of ['app/[period]/page.tsx', 'app/yearly/AnnualEdition.tsx']) {
      const code = readFileSync(f, 'utf8')
      expect(code).toContain('rankings.tracks.plays')
      expect(code).not.toContain('Rank tracks by')
    }
    expect(readFileSync('app/eras/ChapterView.tsx', 'utf8')).toContain("ordered(c.songs, 'plays')")
  })
})
