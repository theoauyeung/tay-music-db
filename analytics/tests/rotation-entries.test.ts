import { describe, expect, it } from 'vitest'
import { rotationIn, type RotationEntry, type RotationFile } from '@/analytics/site/rotation-entries'

const entry = (id: string, entered: string, over: Partial<RotationEntry> = {}): RotationEntry => ({
  kind: 'new', entity_type: 'track', entity_id: id, name: id, artist_name: 'A', entered, entered_week: entered, started: '2027-03-01', away_days: null,
  days: { '2027-03-01': 2, '2027-03-07': 3, '2027-03-08': 4 }, image_url: null, ...over,
})
const file: RotationFile = { version: 1, through: '2027-03-20', entries: [
  entry('sunday', '2027-03-07'), entry('monday', '2027-03-08'), entry('few', '2027-03-07', { days: { '2027-03-07': 1 } }),
  entry('return', '2027-03-07', { kind: 'back', away_days: 120 }), entry('artist', '2027-03-07', { entity_type: 'artist' }),
] }

describe('rotationIn', () => {
  it('lists what started and met the rule in the period, most played first', () => {
    expect(rotationIn(file, '2027-03-01', '2027-03-07', 'week').songs.new.map(x => x.id)).toEqual(['sunday', 'few'])
  })
  it('leaves out a song that needed plays from the week before; its month still lists it', () => {
    expect(rotationIn(file, '2027-03-08', '2027-03-14', 'week').songs.new).toEqual([])
    expect(rotationIn(file, '2027-03-01', '2027-03-31', 'month').songs.new.map(x => x.id)).toContain('monday')
  })
  it('uses the lower bar only for weeks', () => {
    const f = { ...file, entries: [entry('week only', '2027-03-07', { entered: null }), entry('month only', '2027-03-07', { entered_week: null })] }
    expect(rotationIn(f, '2027-03-01', '2027-03-07', 'week').songs.new.map(x => x.id)).toEqual(['week only'])
    expect(rotationIn(f, '2027-03-01', '2027-03-31', 'month').songs.new.map(x => x.id)).toEqual(['month only'])
  })
  it('counts plays only up to the end of the period, so a finished week never changes', () => {
    expect(rotationIn(file, '2027-03-01', '2027-03-07', 'week').songs.new[0].plays).toBe(5)
    expect(rotationIn(file, '2027-03-01', '2027-03-31', 'month').songs.new[0].plays).toBe(9)
  })
  it('keeps returns and artists apart', () => {
    const r = rotationIn(file, '2027-03-01', '2027-03-07', 'week')
    expect([r.songs.back[0].awayDays, r.artists.new.length, r.artists.back.length]).toEqual([120, 1, 0])
  })
})
