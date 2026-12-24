import { describe, expect, it } from 'vitest'
import type { CreditRow } from '../site/attribution'
import { albumTitle, buildEras, type EraPlay } from '../site/eras/build'
import { firstSteadyDay, nextQuarter, quarterId, quartersBetween } from '../site/eras/quarters'
import { effectiveCount, jsd } from '../site/eras/stats'
import { familyOf, genreWeights } from '../site/eras/taxonomy'
import type { EraMeta } from '../site/eras/types'

const TZ = 'America/Los_Angeles'
let n = 0
function play(at: string, artist: string, track = 'Song', minutes = 4, album: string | null = 'Album'): EraPlay {
  return { id: `l${++n}`, listened_at: at, track_name: track, artist_name: artist, album_name: album, ms: minutes * 60_000, measured: true }
}
const solo = (plays: EraPlay[]): CreditRow[] => plays.map(p => ({ listen_id: p.id, artist_key: p.artist_name.toLowerCase(), artist_mbid: null, artist_name: p.artist_name, role: 'primary', credit: 1, share: 1 }))
const meta = (artists: Record<string, Array<[string, number]>>): EraMeta => ({ artists: Object.fromEntries(Object.entries(artists).map(([k, t]) => [k, { tags: t.map(([name, count]) => ({ name, count })), source: 'artist-tags' }])), covers: {} })
/** `hours` of an artist, four plays a day from `day`. */
function spell(day: string, artist: string, hours: number, track = 'Song') {
  return Array.from({ length: hours * 15 }, (_, i) => play(new Date(Date.parse(`${day}T18:00:00Z`) + Math.floor(i / 4) * 86_400_000 / 2 + (i % 4) * 300_000).toISOString(), artist, `${track} ${i % 6}`))
}

describe('genre taxonomy', () => {
  it('puts each tag in the family it sounds like', () => {
    const cases = { britpop: 'rock', 'jazz rap': 'hiphop', 'indie folk': 'folk', 'country pop': 'folk', 'alternative r&b': 'soul', 'tropical house': 'electronic', 'alternative rock': 'indie', 'garage rock': 'rock', 'uk garage': 'electronic', 'pop rap': 'hiphop', 'synth-pop': 'pop', electropop: 'pop', 'hip-hop': 'hiphop', 'jazz fusion': 'jazz' }
    for (const [tag, family] of Object.entries(cases)) expect([tag, familyOf(tag)]).toEqual([tag, family])
  })
  it('leaves out tags that name no sound', () => {
    for (const tag of ['british', '60s', 'seen live', 'female vocals', 'top 100', 'icon']) expect([tag, familyOf(tag)]).toEqual([tag, null])
  })
  it('gives weights that add up to one, and none without a usable tag', () => {
    const w = genreWeights([{ name: 'rock', count: 8 }, { name: 'britpop', count: 18 }, { name: 'british', count: 6 }])
    expect(w.reduce((s, g) => s + g.weight, 0)).toBeCloseTo(1)
    expect(w[0]).toMatchObject({ sub: 'britpop', weight: 18 / 22 }) // "rock" beside a narrower tag counts half
    expect(genreWeights([{ name: 'british', count: 6 }])).toEqual([])
  })
})

describe('quarters', () => {
  it('lists every quarter across years', () => {
    expect(quartersBetween('2023-11-30', '2024-07-01')).toEqual(['2023-q4', '2024-q1', '2024-q2', '2024-q3'])
    expect(nextQuarter('2024-q4')).toBe('2025-q1')
    expect(quarterId('2024-03-31')).toBe('2024-q1')
  })
  it('does not open the archive on a stray play years earlier', () => {
    expect(firstSteadyDay(['2020-04-15', '2023-11-30', '2023-12-07', '2023-12-15', '2023-12-20'])).toBe('2023-11-30')
  })
})

describe('divergence', () => {
  it('runs from 0 to 1 and is the same both ways', () => {
    const a = new Map([['x', 0.5], ['y', 0.5]]), b = new Map([['z', 1]]), c = new Map([['x', 1]])
    expect(jsd(a, a)).toBe(0)
    expect(jsd(a, b)).toBeCloseTo(1)
    expect(jsd(a, c)).toBeCloseTo(jsd(c, a))
    expect(effectiveCount(a)).toBeCloseTo(2)
  })
})

describe('buildEras', () => {
  const now = new Date('2024-11-10T20:00:00Z')
  const tags = meta({ oasis: [['britpop', 10], ['rock', 10]], nujabes: [['jazz rap', 5]] })

  it('cuts quarters at midnight Pacific time', () => {
    const plays = [...spell('2024-02-01', 'Oasis', 6), play('2024-04-01T06:59:00Z', 'Late'), play('2024-04-01T07:01:00Z', 'Early')]
    const { chapters } = buildEras(plays, solo(plays), tags, TZ, now)
    expect(chapters[0].artists.map(a => a.name)).toContain('Late')
    expect(chapters[1].artists.map(a => a.name)).toEqual(['Early'])
  })

  it('counts every minute once, in artists and in genres', () => {
    const plays = [...spell('2024-02-01', 'Oasis', 10), ...spell('2024-02-01', 'Unknown', 5)]
    // Two artists share each Oasis play
    const credits = solo(plays).flatMap(c => (c.artist_name === 'Oasis' ? [{ ...c, share: 0.8 }, { ...c, artist_key: 'nujabes', artist_name: 'Nujabes', role: 'featured' as const, credit: 0.2, share: 0.2 }] : [c]))
    const [c] = buildEras(plays, credits, tags, TZ, now).chapters
    expect(c.ms).toBe(15 * 3_600_000)
    expect(c.artists.reduce((s, a) => s + a.ms, 0)).toBe(c.ms)
    expect(c.genres.reduce((s, g) => s + g.ms, 0)).toBe(c.ms)
    expect(c.genres.find(g => g.id === 'hiphop')!.share).toBeCloseTo(2 / 15)
    expect(c.genres.find(g => g.id === 'unclassified')!.share).toBeCloseTo(5 / 15)
  })

  it('says which quarters are partial, silent and current', () => {
    const plays = [...spell('2024-02-10', 'Oasis', 8), ...spell('2024-10-02', 'Oasis', 8)]
    const a = buildEras(plays, solo(plays), tags, TZ, now)
    expect(a.chapters.map(c => [c.id, c.status])).toEqual([['2024-q1', 'partial'], ['2024-q2', 'empty'], ['2024-q3', 'empty'], ['2024-q4', 'current']])
    expect(a.chapters[3].change).toBeNull() // nothing to compare with after a silent quarter
    expect(a.chapters[1].description).toMatch(/No listening/)
  })

  it('tells a new artist from one who returns', () => {
    const plays = [...spell('2024-01-05', 'Oasis', 20), ...spell('2024-01-05', 'Old Friend', 2), ...spell('2024-04-05', 'Oasis', 20), ...spell('2024-08-01', 'Oasis', 20), ...spell('2024-08-01', 'Old Friend', 8), ...spell('2024-08-01', 'Nujabes', 12)]
    const change = buildEras(plays, solo(plays), tags, TZ, now).chapters[2].change!
    expect(change.firstTime.map(a => a.name)).toEqual(['Nujabes'])
    expect(change.returning.map(a => a.name)).toEqual(['Old Friend'])
    expect(change.returning[0].away).toBeGreaterThan(190)
    expect(change.newShare).toBeCloseTo(12 / 40)
    expect(change.rising[0].name).toBe('Nujabes')
    expect(change.falling).toEqual([]) // Oasis lost half its share but is still the leader
  })

  it('names a chapter by its dates when the evidence is thin', () => {
    const plays = [...spell('2024-01-05', 'Unknown', 15), ...spell('2024-01-05', 'Nameless', 15)]
    const [c] = buildEras(plays, solo(plays), tags, TZ, now).chapters
    expect(c).toMatchObject({ title: 'January–March 2024', titleBasis: null })
    expect(c.description).toMatch(/Too little of this listening has genre metadata/)
  })

  it('never uses a title twice, and gives the reason for each', () => {
    const plays = ['2024-01-05', '2024-04-05', '2024-07-05'].flatMap((d, i) => [...spell(d, 'Oasis', i === 1 ? 6 : 20), ...spell(d, 'Nujabes', i === 1 ? 24 : 8)])
    const { chapters } = buildEras(plays, solo(plays), tags, TZ, now)
    const themed = chapters.filter(c => c.titleBasis)
    expect(themed.length).toBeGreaterThan(0)
    expect(new Set(chapters.map(c => c.title)).size).toBe(chapters.length)
  })

  it('never names a hidden artist, but still counts the listening', () => {
    const plays = [...spell('2024-01-05', 'Taylor Swift', 5), ...spell('2024-01-05', 'Oasis', 20), ...spell('2024-04-05', 'Taylor Swift', 30, 'Hit'), ...spell('2024-04-05', 'Oasis', 10), ...spell('2024-04-05', 'Nujabes', 8, 'Beat')]
    const tagged = meta({ taylorswift: [['pop', 5]], oasis: [['britpop', 10]], nujabes: [['jazz rap', 5]] })
    const archive = buildEras(plays, solo(plays), tagged, TZ, now)
    expect(JSON.stringify(archive)).not.toMatch(/taylor swift/i)
    const c = archive.chapters[1]
    expect(c.artists.map(a => a.name)).toEqual(['Oasis', 'Nujabes'])
    expect(c.definingAlbum?.artist).toBe('Oasis')
    expect(c.ms).toBe(48 * 3_600_000)
    expect(c.artists[0].share).toBeCloseTo(10 / 48)
    expect(c.genres.find(g => g.id === 'pop')!.share).toBeCloseTo(30 / 48)
  })

  it('merges editions of a record and remasters of a song', () => {
    expect(albumTitle('Definitely Maybe (Deluxe Edition Remastered)')).toBe('Definitely Maybe')
    expect(albumTitle("(What's The Story) Morning Glory? (Remastered)")).toBe("(What's The Story) Morning Glory?")
    const plays = [...spell('2024-01-05', 'Oasis', 6), play('2024-01-06T20:00:00Z', 'Oasis', 'Slide Away', 6, 'Definitely Maybe'), play('2024-01-07T20:00:00Z', 'Oasis', 'Slide Away - Remastered 2014', 6, 'Definitely Maybe (Deluxe Edition Remastered)')]
    const [c] = buildEras(plays, solo(plays), tags, TZ, now).chapters
    expect(c.songs.find(x => x.title === 'Slide Away')!.plays).toBe(2)
    expect(c.albums.find(x => x.title === 'Definitely Maybe')).toMatchObject({ plays: 2, tracks: 1 })
  })
})
