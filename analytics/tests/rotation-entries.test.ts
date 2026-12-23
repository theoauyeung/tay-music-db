import { describe, expect, it } from 'vitest'
import { rotationIn, type RotationEntry, type RotationFile } from '@/analytics/site/rotation-entries'

const entry = (id: string, entered: string, over: Partial<RotationEntry> = {}): RotationEntry => ({
  kind: 'new', entity_type: 'track', entity_id: id, name: id, artist_name: 'A', entered, started: '2027-03-01', away_days: null,
  days: { '2027-03-01': 2, '2027-03-07': 3, '2027-03-08': 4 }, image_url: null, ...over,
})
const file: RotationFile = { version: 1, through: '2027-03-20', entries: [
  entry('sunday', '2027-03-07'), entry('monday', '2027-03-08'), entry('few', '2027-03-07', { days: { '2027-03-07': 1 } }),
  entry('return', '2027-03-07', { kind: 'back', away_days: 120 }), entry('artist', '2027-03-07', { entity_type: 'artist' }),
] }

describe('rotationIn', () => {
  it('lists each entry in the one week it entered, most played first', () => {
    expect(rotationIn(file, '2027-03-01', '2027-03-07').songs.new.map(x => x.id)).toEqual(['sunday', 'few'])
    expect(rotationIn(file, '2027-03-08', '2027-03-14').songs.new.map(x => x.id)).toEqual(['monday'])
  })
  it('counts plays only up to the end of the period, so a finished week never changes', () => {
    expect(rotationIn(file, '2027-03-01', '2027-03-07').songs.new[0].plays).toBe(5)
    expect(rotationIn(file, '2027-03-01', '2027-03-31').songs.new[0].plays).toBe(9)
  })
  it('keeps returns and artists apart', () => {
    const r = rotationIn(file, '2027-03-01', '2027-03-07')
    expect([r.songs.back[0].awayDays, r.artists.new.length, r.artists.back.length]).toEqual([120, 1, 0])
  })
})
