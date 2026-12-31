import { describe, expect, it } from 'vitest'
import { FakeDb } from '@/data/database/memory'
import { toEntries, type Entry } from '@/data/hundred/collection'
import { found } from '@/data/hundred/find'
import { mainArtists, numbers } from '@/data/hundred/numbers'
import { albumYear, firstYear } from '@/data/hundred/released'
import { fillYears, readYears } from '@/data/hundred/years'
import { FakeStorage } from './fake-storage'

type Row = [title: string, artist: string, album?: string, year?: number]
const entries = (...rows: Row[]): Entry[] => toEntries(rows.map(([title, artist, album = title, year], i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title, artist, album, year, image: null, recording_mbid: null, spotify_track_id: null, source: 'archive', note: null,
})), [], 'x')

describe('the numbers', () => {
  it('count every song once, whatever its rank', () => {
    const rows: Row[] = [['A', 'Oasis', 'One', 1994], ['B', 'Oasis', 'One', 1994], ['C', 'Blur', 'Two', 2003], ['D', 'Pulp', 'Three', 1971]]
    const n = numbers(entries(...rows), {})
    expect(n).toMatchObject({ songs: 4, artists: 3, albums: 3, span: { from: 1971, to: 2003 }, topDecades: [1990], topArtists: ['Oasis'], undated: 0 })
    expect(n.decades).toEqual([{ decade: 1970, songs: 1 }, { decade: 1980, songs: 0 }, { decade: 1990, songs: 2 }, { decade: 2000, songs: 1 }])
    expect(numbers(entries(...[...rows].reverse()), {})).toEqual({ ...n, ranking: expect.anything() })
  })
  it('leave songs without a year out of the dates, and nowhere else', () => {
    const e = entries(['A', 'X', 'One'], ['B', 'Y', 'Two'])
    expect(numbers(e, {})).toMatchObject({ songs: 2, span: null, decades: [], topDecades: [], undated: 2 })
    expect(numbers(e, { [e[0].key]: 1999, [e[1].key]: null })).toMatchObject({ span: { from: 1999, to: 1999 }, topDecades: [1990], undated: 1 })
  })
  it('prefer a year set by hand', () => {
    const e = entries(['A', 'X', 'One', 1969])
    expect(numbers(e, { [e[0].key]: 2009 }).span).toEqual({ from: 1969, to: 1969 })
  })
  it('put the artist with the higher song first when two are tied', () => {
    const n = numbers(entries(['A', 'Zed'], ['B', 'Two'], ['C', 'Abba'], ['D', 'Two']), {})
    expect(n.ranking).toEqual([{ name: 'Two', songs: 2, rank: 1 }, { name: 'Zed', songs: 1, rank: 2 }, { name: 'Abba', songs: 1, rank: 2 }])
  })
  it('name every artist and decade that is tied', () => {
    const n = numbers(entries(['A', 'X', '1', 1990], ['B', 'Y', '2', 2000]), {})
    expect([n.topArtists, n.topDecades, n.ranking.map(a => a.rank)]).toEqual([['X', 'Y'], [1990, 2000], [1, 1]])
    const many = numbers(entries(...'abcdefg'.split('').map((x): Row => [x, `Artist ${x}`])), {})
    expect([many.ranking.length, many.ranking.at(-1)]).toEqual([7, { name: 'Artist g', songs: 1, rank: 1 }])
  })
  it('count a collaboration for its main artist, and never cut a name in two', () => {
    expect(mainArtists(['Drake, Rihanna', 'Drake', 'Dave (feat. Tems)', 'Dave'])).toEqual(['Drake', 'Drake', 'Dave', 'Dave'])
    const whole = ['Black Country, New Road', 'Earth, Wind & Fire', 'Noel Gallagher', "Noel Gallagher's High Flying Birds", 'The The', 'The Theme']
    expect(mainArtists(whole)).toEqual(whole)
  })
  it('take two editions of an album as one', () => {
    expect(numbers(entries(['A', 'The Beatles', 'Abbey Road'], ['B', 'The Beatles', 'Abbey Road (Remastered 2009)'], ['C', 'Someone', 'Abbey Road']), {}).albums).toBe(2)
  })
})

describe('the search', () => {
  it.each([['radioh', true], ['Karma radiohead', true], ['karma police', true], ['  ', true], ['adiohead', false], ['karma oasis', false], ['!?', false]])('for "%s"', (q, hit) => {
    expect(found(q, { title: 'Karma Police', artist: 'Radiohead' })).toBe(hit)
  })
  it('does not mind accents, dots and apostrophes', () => {
    expect([['mkgee', 'Mk.gee'], ['mk.gee', 'Mk.gee'], ['beyonce', 'Beyoncé'], ["gallagher's", 'Noel Gallagher’s High Flying Birds'], ['gallaghers', "Noel Gallagher's High Flying Birds"]].map(([q, artist]) => found(q, { title: 'x', artist }))).toEqual([true, true, true, true, true])
  })
})

describe('release years', () => {
  const recording = (title: string, artist: string, dates: string[], more = {}) => ({ id: 'x', title, score: 100, 'artist-credit': [{ name: artist, artist: { id: 'a', name: artist } }], releases: dates.map(date => ({ date, status: 'Official' })), ...more })
  it('are of the first official release of this very recording', () => {
    const song = { title: 'Something - Remastered 2009', artist: 'The Beatles' }
    expect(firstYear(song, [recording('Something', 'The Beatles', ['2009-09-09', '1969-09-26', '']), recording('Something', 'Shirley Bassey', ['1960']), recording('Something', 'The Beatles', ['1965'], { disambiguation: 'demo' }),
      recording('Something', 'The Beatles', [], { releases: [{ date: '1968', status: 'Bootleg' }] })])).toBe(1969)
    expect(firstYear(song, [])).toBeNull()
  })
  it('take the first release of the album, but not of a compilation', () => {
    const album = (title: string, date: string, types: string[] = []) => ({ title, 'first-release-date': date, 'secondary-types': types, 'artist-credit': [{ name: 'Marvin Gaye' }] })
    const song = { artist: 'Marvin Gaye', album: 'Midnight Love (Deluxe Edition)' }
    expect(albumYear(song, [album('Midnight Love', '1982-10-01'), album('Midnight Love', '1975', ['Compilation']), album('Other', '1970')])).toBe(1982)
    expect(albumYear(song, [album('Midnight Love', '')])).toBeNull()
  })
  it('come from the archive where it knows the album, and are asked for once otherwise', async () => {
    const files = new FakeStorage(), rows = new FakeDb(), asked: string[] = []
    rows.tables.artists = [{ artist_mbid: 'b', artist_name: 'The Beatles' }]
    rows.tables.albums = [
      { release_group_mbid: 'r1', artist_mbid: 'b', mb_title: 'Abbey Road', first_release_date: '1969-09-26', secondary_types: [] },
      { release_group_mbid: 'r2', artist_mbid: 'b', mb_title: '1967–1970', first_release_date: '1973-04-02', secondary_types: ['Compilation'] },
    ]
    const query = (t: string) => { const q = rows.from(t); q.not = (c: string) => q.neq(c, null); return q }
    const db = { storage: files.storage, from: query }
    const list = entries(['Something', 'The Beatles', 'Abbey Road (Remastered 2009)'], ["Don't Let Me Down", 'The Beatles', '1967-1970'], ['Lost', 'Nobody'])
    const ask = async (s: { title: string }) => { asked.push(s.title); if (s.title === 'Lost') throw new Error('busy'); return 1969 }
    expect(await fillYears(db, list, 1000, { ask, pause: 0 })).toEqual({ found: 2, left: 1 })
    expect(asked).toEqual(["Don't Let Me Down", 'Lost'])
    expect(Object.values(await readYears(db))).toEqual([1969, 1969])
    await fillYears(db, list, 1000, { ask, pause: 0 }) // only what had no answer is asked again
    expect(asked).toEqual(["Don't Let Me Down", 'Lost', 'Lost'])
  })
})
