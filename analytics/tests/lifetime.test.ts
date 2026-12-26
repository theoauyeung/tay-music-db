import { describe, expect, it } from 'vitest'
import type { CreditRow } from '../site/attribution'
import { buildLifetime, joinNames, problems, SHOWN, type LifetimePlay } from '../site/lifetime/build'
import { cutoff, dueAt, editionsDue, register, type Kept } from '../site/lifetime/editions'
import { HIDDEN, visible, visibleEdition } from '../site/lifetime/hidden'
import { searchArchive } from '../site/lifetime/search'
import { recordingTitle } from '../site/lifetime/song'
import { archiveOf, editionsIn, fileOf, lifetimeStore } from '../site/lifetime/store'
import type { LifetimeArchive } from '../site/lifetime/types'
import { fetchAll } from '@/data/database/fetch-all'

const TZ = 'America/Los_Angeles'
let n = 0
const play = (at: string, artist: string, track: string): LifetimePlay => ({ id: `p${++n}`, listened_at: at, track_name: track, artist_name: artist, album_name: 'Album' })
const times = (k: number, artist: string, track: string, day = '2026-05-01') => Array.from({ length: k }, (_, i) => play(`${day}T18:${String(i % 60).padStart(2, '0')}:00Z`, artist, track))
const credit = (p: LifetimePlay, name: string, share = 1, role: CreditRow['role'] = 'primary', mbid: string | null = null): CreditRow =>
  ({ listen_id: p.id, artist_key: mbid ?? `name:${name.toLowerCase()}`, artist_mbid: mbid, artist_name: name, role, credit: share, share })
const solo = (plays: LifetimePlay[]) => plays.map(p => credit(p, p.artist_name))
const TAGS: Record<string, Array<{ name: string; count: number }>> = { Oasis: [{ name: 'britpop', count: 5 }], Nujabes: [{ name: 'jazz rap', count: 3 }, { name: 'nu jazz', count: 1 }] }
const build = (plays: LifetimePlay[], credits = solo(plays), year = 2026, previous: LifetimeArchive | null = null) =>
  buildLifetime({ year, status: 'final', timezone: TZ, now: new Date(`${year + 1}-01-01T16:00:00Z`), plays, credits, tags: a => TAGS[a] ?? [], previous })

describe('songs', () => {
  it('joins releases of one recording', () => {
    for (const [a, b] of [
      ['Slide Away', 'Slide Away - Remastered 2014'], ['My Sweet Lord (2014 Remaster)', 'My Sweet Lord - 2014 Remaster'], ['Get Lucky (Radio Edit) [feat. Pharrell Williams]', 'Get Lucky (feat. Pharrell Williams)'],
      ['All The Stars (with SZA)', 'All The Stars (with SZA) - From "Black Panther: The Album"'], ["Love Story (Taylor's Version)", 'Love Story (Taylor’s Version)'], ['Closure', 'Closure - Extended Mix'],
      ['About You (Live from New York)', 'About You - Live from New York'], ['Here I Go Again - 2018 Remaster', 'Here I Go Again - 1987 Version / 2018 Remaster'],
    ]) expect([a, recordingTitle(a)]).toEqual([a, recordingTitle(b)])
  })
  it('keeps other recordings apart', () => {
    for (const [a, b] of [
      ['Love Story', 'Love Story (Taylor’s Version)'], ['About You', 'About You - Live from New York'], ['Down Low', 'Down Low - YDG Remix'], ['Tearing Me Up', 'Tearing Me Up - RAC Mix'],
      ['Jamming', 'Jamming - FISHER Rework'], ['Luv (sic) pt2', 'Luv (sic) pt4 (feat. Shing02)'], ['Christmas Time Is Here - Vocal', 'Christmas Time Is Here - Instrumental'], ['Everything', 'Everything - Demo'],
    ]) expect(recordingTitle(a)).not.toBe(recordingTitle(b))
  })
  it('never leaves a title empty', () => {
    for (const t of ['(Remastered)', 'Extended Mix', '...', '(I Can’t Get No) Satisfaction']) expect(recordingTitle(t)).not.toBe('')
  })
})

describe('an edition', () => {
  it('divides plays among artists and genres, and counts songs whole', () => {
    const a = times(10, 'Oasis', 'Supersonic'), b = times(4, 'Nujabes', 'Feather'), c = times(6, 'Nobody', 'Hum')
    const credits = [...solo(a), ...solo(c), ...b.flatMap(p => [credit(p, 'Nujabes', 0.9), credit(p, 'Cise Starr', 0.1, 'featured'), credit(p, 'Engineer', 0, 'contributor')])]
    const out = build([...a, ...b, ...c], credits), { edition: e, archive } = out
    expect(problems(out)).toEqual([])
    expect(e).toMatchObject({ plays: 20, artistCount: 3, guests: 1, songCount: 3, genreCount: 3, previous: null })
    expect(archive.artists.map(x => [x.rank, x.name, x.plays])).toEqual([[1, 'Oasis', 10], [2, 'Nobody', 6], [3, 'Nujabes', 3.6], [4, 'Cise Starr', 0.4]])
    expect(archive.songs.map(x => [x.title, x.plays, x.share])).toEqual([['Supersonic', 10, 0.5], ['Hum', 6, 0.3], ['Feather', 4, 0.2]])
    // Nujabes: three quarters hip-hop, one quarter jazz. Two artists have no tags.
    expect(Object.fromEntries(e.genres.map(g => [g.id, g.plays]))).toEqual({ rock: 10, hiphop: 2.7, jazz: 0.9, unclassified: 6.4 })
    expect(e.genres.at(-1)).toMatchObject({ id: 'unclassified', rank: null })
    expect(e.genres.reduce((s, g) => s + g.share, 0)).toBeCloseTo(1)
  })
  it('takes percentages from all plays, also those not shown', () => {
    const plays = Array.from({ length: SHOWN + 50 }, (_, i) => times(2, `Artist ${i}`, 'Song')).flat()
    const { edition: e, archive } = build(plays)
    expect([e.artists.length, archive.artists.length, e.artistCount]).toEqual([SHOWN, SHOWN + 50, SHOWN + 50])
    expect(e.artists[0].share).toBeCloseTo(1 / (SHOWN + 50))
  })
  it('ends at midnight in the archive timezone', () => {
    expect(cutoff(2026, TZ).toISOString()).toBe('2027-01-01T08:00:00.000Z')
    const { edition: e } = build([play('2027-01-01T07:59:59Z', 'Oasis', 'Last'), play('2027-01-01T08:00:00Z', 'Oasis', 'Too late')])
    expect(e).toMatchObject({ plays: 1, to: '2026-12-31' })
    expect(e.songs[0].title).toBe('Last')
  })
  it('counts a play once, even when it is handed over twice', () => {
    const plays = times(3, 'Oasis', 'Supersonic')
    expect(build([...plays, plays[0]], solo(plays)).edition.plays).toBe(3)
  })
  it('joins an artist without an ID to the one with that name, unless two share it', () => {
    const [p, q, r] = times(3, 'JID', 'Song')
    expect(new Set(joinNames([credit(p, 'JID', 1, 'primary', 'id-1'), credit(q, 'J.I.D')]).map(c => c.artist_key))).toEqual(new Set(['id-1']))
    expect(joinNames([credit(p, 'JID', 1, 'primary', 'id-1'), credit(q, 'JID', 1, 'primary', 'id-2'), credit(r, 'JID')]).map(c => c.artist_key)).toEqual(['id-1', 'id-2', 'name:jid'])
  })
  it('shows how each entry moved since the edition before', () => {
    const old = [...times(5, 'Oasis', 'Supersonic'), ...times(3, 'Nujabes', 'Feather'), ...times(1, 'JID', 'Song')]
    const first = build(old)
    expect('was' in first.edition.artists[0]).toBe(false)
    const all = [...old, ...times(9, 'Nujabes', 'Feather', '2027-03-01'), ...times(7, 'New Band', 'Debut', '2027-04-01'), ...times(1, 'JID', 'Song', '2027-05-01')]
    // JID has been given an ID in the meantime
    const credits = all.map(p => (p.artist_name === 'JID' ? credit(p, 'JID', 1, 'primary', 'id-1') : credit(p, p.artist_name)))
    const { edition: e } = build(all, credits, 2027, first.archive)
    expect(e.previous).toBe(2026)
    expect(e.artists.map(a => [a.rank, a.name, a.was])).toEqual([[1, 'Nujabes', 2], [2, 'New Band', null], [3, 'Oasis', 1], [4, 'JID', 3]])
    expect(e.songs.map(x => [x.title, x.was])).toEqual([['Feather', 2], ['Debut', null], ['Supersonic', 1], ['Song', 3]])
    expect(e.genres.filter(g => g.rank).map(g => [g.id, g.was])).toEqual([['hiphop', 2], ['rock', 1], ['jazz', 3]])
  })
  it('is refused when it does not add up', () => {
    const out = build(times(5, 'Oasis', 'Supersonic'))
    expect(problems({ ...out, edition: { ...out.edition, plays: 9, to: '2027-01-01' } })).toHaveLength(4)
  })
})

describe('the calendar', () => {
  const final = (year: number): Kept => ({ year, status: 'final' }), early: Kept = { year: 2026, status: 'preliminary' }
  it('publishes a preliminary edition once, then a final one each 1 January', () => {
    expect(editionsDue(new Date('2026-12-25T20:00:00Z'), TZ, [])).toEqual([early])
    expect(editionsDue(new Date('2026-12-26T20:00:00Z'), TZ, [early])).toEqual([])
    expect(editionsDue(new Date('2027-01-01T08:30:00Z'), TZ, [early])).toEqual([]) // the last plays are still arriving
    expect(dueAt(2026, TZ).toISOString()).toBe('2027-01-01T14:00:00.000Z')
    expect(editionsDue(new Date('2027-01-01T15:20:00Z'), TZ, [early])).toEqual([final(2026)])
    for (const day of ['2027-01-02', '2027-07-01', '2027-12-31']) expect(editionsDue(new Date(`${day}T15:20:00Z`), TZ, [early, final(2026)])).toEqual([])
    expect(editionsDue(new Date('2028-01-01T15:20:00Z'), TZ, [early, final(2026)])).toEqual([final(2027)])
  })
  it('catches up on missed years, oldest first', () => {
    expect(editionsDue(new Date('2029-01-03T15:20:00Z'), TZ, [early])).toEqual([final(2026), final(2027), final(2028)])
  })
  it('lists a year once, the final edition before the preliminary one', () => {
    expect(register([final(2027), early, final(2026)])).toEqual([final(2027), final(2026)])
    expect(register([final(2026), early])).toEqual([final(2026)])
  })
})

/** Supabase Storage, as far as it is used here. */
function storage() {
  const files = new Map<string, string>()
  const bucket = {
    list: async () => ({ data: [...files.keys()].map(name => ({ name })), error: null }),
    download: async (name: string) => (files.has(name) ? { data: { text: async () => files.get(name)! }, error: null } : { data: null, error: { status: 404, message: 'Object not found' } }),
    upload: async (name: string, body: string, { upsert }: { upsert: boolean }) => {
      if (files.has(name) && !upsert) return { error: { message: 'The resource already exists' } }
      files.set(name, body)
      return { error: null }
    },
  }
  return { files, db: { storage: { createBucket: async () => ({}), from: () => bucket } } }
}

describe('the store', () => {
  it('never replaces a final edition, and keeps the preliminary one apart', async () => {
    const { files, db } = storage(), store = lifetimeStore(db)
    const { edition, archive } = build(times(5, 'Oasis', 'Supersonic'))
    await store.save({ ...edition, status: 'preliminary' }, archive)
    await store.save({ ...edition, status: 'preliminary' }, archive)
    await store.save(edition, archive)
    const before = new Map(files)
    await expect(store.save({ ...edition, plays: 1 }, { ...archive, songs: [] })).rejects.toThrow('final')
    expect(files).toEqual(before)
    expect(register(await store.list())).toEqual([{ year: 2026, status: 'final' }])
    expect((await store.edition({ year: 2026, status: 'final' }))!.plays).toBe(5)
  })
  it('does not count an edition whose page file is missing', () => {
    const e: Kept = { year: 2027, status: 'final' }
    expect(editionsIn([archiveOf(e), '2026-preliminary-archive.json', '.emptyFolderPlaceholder'])).toEqual([])
    expect(editionsIn([archiveOf(e), fileOf(e)])).toEqual([e])
  })
})

describe('reading and searching', () => {
  it('reads past the limit of a thousand rows', async () => {
    const all = Array.from({ length: 7_345 }, (_, i) => ({ id: i }))
    const rows = await fetchAll<{ id: number }>(() => ({ range: async (a: number, b: number) => ({ data: all.slice(a, b + 1), error: null }) }))
    expect(rows).toEqual(all)
  })
  it('finds artists and songs anywhere in the archive with their lifetime rank', () => {
    const { archive } = build([...times(5, 'Oasis', 'Supersonic'), ...times(3, 'Beyoncé', 'Halo'), ...times(2, 'Oasis', 'Wonderwall')])
    expect(searchArchive(archive, 'artists', 'beyonce').rows).toMatchObject([{ rank: 2, name: 'Beyoncé' }])
    expect(searchArchive(archive, 'songs', 'oasis wonder').rows).toMatchObject([{ rank: 3, title: 'Wonderwall' }])
    expect(searchArchive(archive, 'songs', '!!').total).toBe(0)
  })
})

describe('artists left out by choice', () => {
  const [A, B, C] = HIDDEN
  const first = [...times(9, A, 'Hit'), ...times(8, 'Oasis', 'Supersonic'), ...times(7, B, 'Truck'), ...times(6, 'Nujabes', 'Feather'), ...times(1, 'JID', `Song (feat. ${C})`)]
  it('closes the gaps, keeps the totals and leaves the stored edition alone', () => {
    const { edition, archive } = build(first), before = JSON.stringify(archive), e = visibleEdition(edition, archive)
    expect(e.artists.map(a => [a.rank, a.name])).toEqual([[1, 'Oasis'], [2, 'Nujabes'], [3, 'JID']])
    expect(e.songs.map(x => [x.rank, x.title])).toEqual([[1, 'Supersonic'], [2, 'Feather'], [3, 'Song']])
    expect(e).toMatchObject({ hidden: true, plays: 31, artistCount: edition.artistCount })
    expect(e.artists[0].share).toBeCloseTo(8 / 31)
    for (const n of HIDDEN) { expect(JSON.stringify(e)).not.toContain(n); expect(searchArchive(visible(archive), 'songs', n).total).toBe(0) }
    expect(JSON.stringify(archive)).toBe(before)
  })
  it('compares places as they were seen', () => {
    const all = [...first, ...times(5, 'Nujabes', 'Feather', '2027-02-01')]
    const { edition, archive } = build(all, solo(all), 2027, build(first).archive)
    expect(visibleEdition(edition, archive).artists.map(a => [a.name, a.rank, a.was])).toEqual([['Nujabes', 1, 2], ['Oasis', 2, 1], ['JID', 3, 3]])
  })
  it('brings all of them back once none is in the top hundred, not before', () => {
    const crowd = Array.from({ length: 100 }, (_, i) => times(3, `Artist ${i}`, 'Song')).flat(), low = HIDDEN.flatMap(h => times(1, h, 'Hit'))
    const out = build([...crowd, ...low]), back = visibleEdition(out.edition, out.archive)
    expect(back.hidden).toBe(false)
    expect(searchArchive(visible(out.archive), 'artists', A).total).toBe(1)
    const one = build([...crowd, ...low, ...times(9, B, 'Truck')])
    expect(visible(one.archive).artists.some(a => HIDDEN.includes(a.name))).toBe(false)
  })
})
