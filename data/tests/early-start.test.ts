import { describe, expect, it } from 'vitest'
import { matchStreams } from '@/data/spotify/history'

const T0 = Date.UTC(2026, 11, 17, 2, 20) // when the stream started
const at = (s: number) => new Date(T0 + s * 1000).toISOString()
const stream = (start: number, seconds: number) => ({ ts: at(start + seconds), ms: seconds * 1000, track: 'Walk of Life', trackId: 'x' })
const play = (id: string, s: number) => ({ id, listened_at: at(s), track_name: 'Walk of Life', spotify_track_id: null })
const pairs = (...args: Parameters<typeof matchStreams>) => [...matchStreams(...args)].map(([i, p]) => [i, p.id])

describe('a start logged too early', () => {
  it('is the same play', () => {
    expect(pairs([stream(0, 247)], [play('a', -73)])).toEqual([[0, 'a']])
    expect(pairs([stream(0, 247)], [play('a', -121)])).toEqual([])
  })
  it('never takes the place of an exact match', () => {
    expect(pairs([stream(0, 247)], [play('early', -60), play('end', 247)])).toEqual([[0, 'end']])
  })
  it('is not matched to a skip', () => {
    expect(pairs([stream(0, 2)], [play('a', -60)])).toEqual([])
  })
  it('leaves a replay as a play of its own', () => {
    expect(pairs([stream(0, 247), stream(250, 247)], [play('first', 0)])).toEqual([[0, 'first']])
  })
})
