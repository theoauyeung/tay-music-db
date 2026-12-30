import { describe, expect, it } from 'vitest'
import { dayPart, genresOf, sessionMonths, sessionYears, type DraftSession } from '@/analytics/site/observatory/behaviour'

const META = { artists: { ann: { tags: [{ name: 'britpop', count: 1 }] }, bob: { tags: [{ name: 'techno', count: 1 }] } } }
const session = (id: string, shares: number[], who: Array<[string, number]>, week = '2030-01-07'): DraftSession => ({
  id, start: `${id.slice(0, 10)}T20:00`, span: 30, week, shares, z: [0, 0, 0, 0, 0, 0, 0], fits: true, album: 0, measured: true,
  tracks: who.map(([name, minutes]) => ({ at: '20:00', title: 't', artist: name, lead: name, album: 'x', minutes, credits: [[name, 1]] })),
})

describe('genres of the archetypes', () => {
  it('give each archetype its share of the minutes, and leave out what has no genre', () => {
    const g = genresOf('2030', [session('2030-01-07-1', [0.5, 0.5, 0, 0], [['Ann', 30]]), session('2030-01-08-1', [1, 0, 0, 0], [['Bob', 30], ['Nobody', 20]])], META)
    expect(g.classified).toBeCloseTo(60 / 80, 3)
    expect(g.usual).toEqual({ rock: 0.5, electronic: 0.5 })
    expect(g.archetypes[0].rock).toBeCloseTo(1 / 3, 3)
    expect(g.archetypes[1]).toEqual({ rock: 1, electronic: 0 })
  })
})

describe('the files of the explorer', () => {
  const all = [session('2030-01-31-1', [1, 0, 0, 0], [['Ann', 3], ['Bob', 4], ['Ann', 2]]), session('2030-02-01-1', [0, 1, 0, 0], [['Bob', 4]]), session('2031-02-01-1', [0, 1, 0, 0], [['Cy', 4]])]
  it('hold a year in lines and a month in full', () => {
    const [y] = sessionYears(all)
    expect(y.sessions.map(x => x.artists.map(i => y.artists[i]))).toEqual([['Ann', 'Bob'], ['Bob']])
    const months = sessionMonths(all, a => (a === 'Ann' ? 'cover' : null))
    expect(months.map(m => m.month)).toEqual(['2030-01', '2030-02', '2031-02'])
    expect(months[0].sessions[0]).toMatchObject({ artists: 2 })
    expect(months[0].sessions[0].tracks.map(t => t.image_url)).toEqual(['cover', null, 'cover'])
    expect(JSON.stringify(months)).not.toContain('credits')
  })
})

describe('the time of day', () => {
  it('is given as a part of the day', () => {
    expect(['00:10', '04:59', '05:00', '11:59', '12:00', '17:00', '21:59', '22:00'].map(h => dayPart(`2030-01-01T${h}`)))
      .toEqual(['night', 'night', 'morning', 'morning', 'afternoon', 'evening', 'evening', 'night'])
  })
  it('never reaches the public files as an exact time', () => {
    const all = [session('2030-01-01-1', [1, 0, 0, 0], [['Ann', 30]])]
    expect(JSON.stringify([sessionYears(all), sessionMonths(all, () => null)])).not.toMatch(/\d\d:\d\d|"start"|"at"/)
  })
})
