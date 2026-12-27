import { describe, expect, it } from 'vitest'
import { sameArtist, sameRecording, toDraft, toEntries, type Collection, type Song } from '@/data/hundred/collection'
import { parseLine, parseList, spotifyLink } from '@/data/hundred/parse'
import { songsIn } from '@/data/hundred/playlist'
import { agreement, groupPlays, patterns } from '@/data/hundred/search'
import { Conflict, current, publish, readVersion, versions } from '@/data/hundred/store'
import { FakeStorage } from './fake-storage'

const song = (title: string, artist: string, more: Partial<Song> = {}): Song => ({ title, artist, album: 'Album', image: null, recording_mbid: null, spotify_track_id: null, source: 'archive', ...more })
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const draft = (n: number, title = `Song ${n}`, artist = 'Someone', more = {}) => ({ ...song(title, artist), id: id(n), note: null, ...more })

describe('one recording', () => {
  it('is recognised as a remaster, with guests and in other spelling', () => {
    expect(sameRecording(song('Something - Remastered 2009', 'The Beatles'), song('Something', 'the beatles'))).toBe(true)
    expect(sameRecording(song('Take Care', 'Drake, Rihanna'), song('Take Care (feat. Rihanna)', 'Drake'))).toBe(true)
  })
  it('is not a live version, or a song of the same name', () => {
    expect(sameRecording(song('Supersonic', 'Oasis'), song('Supersonic (Live)', 'Oasis'))).toBe(false)
    expect(sameRecording(song('Hello', 'Adele'), song('Hello', 'Lionel Richie'))).toBe(false)
    expect(sameArtist('Low', 'Lower Dens')).toBe(false)
  })
})

describe('publishing', () => {
  it('numbers the songs in order and dates only what changed', () => {
    const first = toEntries([draft(1), draft(2)], [], 'monday')
    expect(first.map(e => [e.rank, e.updated_at])).toEqual([[1, 'monday'], [2, 'monday']])
    const next = toEntries([draft(3), { ...draft(2), note: '  why  ' }, draft(1)], first, 'tuesday')
    expect(next.map(e => [e.rank, e.title, e.note, e.updated_at])).toEqual([[1, 'Song 3', null, 'tuesday'], [2, 'Song 2', 'why', 'tuesday'], [3, 'Song 1', null, 'monday']])
  })
  it('refuses more than a hundred, doubles, and anything malformed', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => draft(i + 1))
    expect(toEntries(many(100), [], 'x')).toHaveLength(100)
    expect(() => toEntries(many(101), [], 'x')).toThrow(/100 songs at most/)
    expect(() => toEntries([draft(1, 'Hit', 'A'), draft(2, 'Hit - Remastered 2011', 'A')], [], 'x')).toThrow(/twice/)
    expect(() => toEntries([draft(1), draft(1, 'Other')], [], 'x')).toThrow(/twice/)
    for (const bad of [null, {}, [null], [{ ...draft(1), title: ' ' }], [{ ...draft(1), id: 'x' }], [{ ...draft(1), image: 'https://evil.example/a.jpg' }], [{ ...draft(1), image: 'javascript:alert(1)' }], [{ ...draft(1), note: 'a'.repeat(1501) }]]) expect(() => toEntries(bad, [], 'x')).toThrow()
  })
  it('keeps every version, and lets only one of two editors publish', async () => {
    const db = new FakeStorage(), list = (version: number, title: string): Collection => ({ version, published_at: 'x', entries: toEntries([draft(1, title)], [], 'x') })
    expect(await current(db)).toBeNull()
    await publish(db, list(1, 'Old'))
    const both = await Promise.allSettled([publish(db, list(2, 'Mine')), publish(db, list(2, 'Yours'))])
    expect(both.map(r => r.status)).toEqual(['fulfilled', 'rejected'])
    expect((both[1] as PromiseRejectedResult).reason).toBeInstanceOf(Conflict)
    expect((await current(db))!.entries[0].title).toBe('Mine')
    expect((await versions(db)).map(v => v.version)).toEqual([2, 1])
    expect((await readVersion(db, 1))!.entries.map(toDraft)[0].title).toBe('Old')
    db.down = true
    await expect(current(db)).rejects.toThrow() // an outage is never taken for an empty list
  })
})

describe('a pasted list', () => {
  it('loses its numbering, and keeps numbers that belong to a title', () => {
    expect(parseList('1. Supersonic - Oasis\n\n2) 99 Problems – JAY-Z').map(l => l.text)).toEqual(['Supersonic - Oasis', '99 Problems – JAY-Z'])
    expect(parseList('1 Supersonic\n2 Hello').map(l => l.text)).toEqual(['Supersonic', 'Hello'])
    expect(parseList('99 Problems - JAY-Z\n1979 - The Smashing Pumpkins\n22 - Taylor Swift').map(l => l.text)).toEqual(['99 Problems - JAY-Z', '1979 - The Smashing Pumpkins', '22 - Taylor Swift'])
  })
  it('is cut into title and artist wherever that is possible', () => {
    expect(parseLine('“Supersonic” by Oasis').parts).toEqual([['Supersonic', 'Oasis']])
    expect(parseLine('Something - Remastered 2009 - The Beatles').parts).toEqual([['Something', 'Remastered 2009 - The Beatles'], ['Something - Remastered 2009', 'The Beatles']])
    expect(parseLine('Supersonic\tOasis').parts).toEqual([['Supersonic', 'Oasis']])
  })
  it('knows Spotify links', () => {
    const x = '3h5T5JypYU7huFiVYhv1dr'
    expect(spotifyLink(`https://open.spotify.com/playlist/${x}?si=1`)).toEqual({ kind: 'playlist', id: x })
    expect(spotifyLink(`https://open.spotify.com/intl-de/track/${x}`)).toEqual({ kind: 'track', id: x })
    expect(parseLine(`spotify:track:${x}`).spotify).toBe(x)
    expect(spotifyLink('https://evil.example/playlist/abc')).toBeNull()
  })
  it('reads the songs of a playlist page, and says when it cannot', () => {
    const page = (data: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { state: { data } } } })}</script>`
    const found = songsIn(page({ entity: { type: 'playlist', name: 'Mine', trackList: [{ uri: 'spotify:track:3h5T5JypYU7huFiVYhv1dr', title: 'Hit', subtitle: 'A,\u00a0B' }, { uri: 'spotify:episode:x', title: 'Talk', subtitle: 'C' }] } }))!
    expect(found).toEqual({ name: 'Mine', lines: [{ text: 'Hit – A, B', parts: [['Hit', 'A, B']], spotify: '3h5T5JypYU7huFiVYhv1dr' }] })
    expect(songsIn(page({}))).toBeNull()
    expect(songsIn('<html>')).toBeNull()
  })
})

describe('searching', () => {
  it('looks for words, whatever the apostrophe, and passes on no signs', () => {
    expect(patterns('Don’t Look Back (In Anger)')).toEqual(['Don%t', 'Look', 'Back', 'In', 'Anger'])
    expect(patterns('dont')).toEqual(['don%t'])
    expect(patterns('a",id.eq.1) - feat. *')).toEqual(['a%id%eq%1'])
  })
  it('joins plays into songs, with the most played album first', () => {
    const play = (track_name: string, album_name: string, mbid: string | null = null) => ({ track_name, artist_name: 'Oasis', album_name, recording_mbid: mbid, release_group_mbid: null, spotify_track_id: null })
    const [first, second] = groupPlays([play('Hello', 'B'), play('Live Forever', 'Best Of'), play('Live Forever - Remastered', 'Definitely Maybe'), play('Live Forever', 'Definitely Maybe', 'm')])
    expect(first.map(a => [a.album, a.plays, a.recording_mbid])).toEqual([['Definitely Maybe', 2, 'm'], ['Best Of', 1, null]])
    expect(second[0].title).toBe('Hello')
    const credits = groupPlays([play('Hit', 'A'), play('Hit', 'A'), { ...play('Hit', 'A'), artist_name: 'Oasis, A Guest' }])
    expect(credits.map(s => s.map(a => [a.artist, a.plays]))).toEqual([[['Oasis', 3]]])
  })
  it('is only sure when title and artist both agree, in either order', () => {
    const s = song('Supersonic - Remastered', 'Oasis')
    for (const line of ['Supersonic - Oasis', 'Oasis – Supersonic', 'supersonic by oasis', 'Oasis Supersonic']) expect(agreement(parseLine(line), s)).toBe(2)
    for (const line of ['Supersonic', 'Supersonic - Blur', 'Hello - Oasis']) expect(agreement(parseLine(line), s)).toBe(1)
    expect(agreement(parseLine('Supersonic (Live) - Oasis'), s)).toBe(1)
  })
})
