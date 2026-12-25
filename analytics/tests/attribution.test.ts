import { describe, it, expect } from 'vitest'
import fixture from './fixtures/attribution-cases.json'
import { attributeListens, buildCatalogue, creditWeights, DEFAULT_ATTRIBUTION, parseAttributionConfig, resolveRoles, type AttributionListen, type RecordingCredit } from '@/analytics/site/attribution'

describe('roles and credit (cases shared with Python)', () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      const roles = resolveRoles({
        title: c.title, artistName: c.artist, artistMbid: null,
        mb: (c.mb as string[][]).map(([name, join]) => ({ mbid: null, name, join })),
        spotify: c.spotify ? { artists: c.spotify.map(name => ({ id: null, name })), releaseArtists: c.release } : null,
      })
      const w = creditWeights(roles.map(r => r.role), DEFAULT_ATTRIBUTION)
      expect(roles.map((r, i) => [r.name, r.role, Math.round(w[i] * 1e6) / 1e6])).toEqual(c.expect)
    })
  }
})

describe('creditWeights', () => {
  it('independent scheme does not normalise, and a solo artist still earns 1', () => {
    const cfg = { ...DEFAULT_ATTRIBUTION, scheme: 'independent' as const, independent: { primary: 0.9, coPrimary: 0.7, featured: 0.3 } }
    expect(creditWeights(['primary'], cfg)).toEqual([1])
    expect(creditWeights(['primary', 'contributor'], cfg)).toEqual([1, 0])
    expect(creditWeights(['primary', 'featured', 'featured'], cfg)).toEqual([0.9, 0.3, 0.3])
    expect(creditWeights(['primary', 'primary'], cfg)).toEqual([0.7, 0.7])
  })
})

describe('parseAttributionConfig', () => {
  it('falls back field by field on missing or invalid values', () => {
    expect(parseAttributionConfig(null)).toEqual(DEFAULT_ATTRIBUTION)
    expect(parseAttributionConfig({ scheme: 'nope', featuredShare: 4 })).toEqual(DEFAULT_ATTRIBUTION)
    expect(parseAttributionConfig({ featuredShare: 0.35 }).featuredShare).toBe(0.35)
  })
})

describe('attributeListens', () => {
  const listen = (id: string, title: string, artist: string, extra: Partial<AttributionListen> = {}): AttributionListen =>
    ({ id, track_name: title, artist_name: artist, artist_mbid: null, recording_mbid: null, ...extra })
  const credit = (rec: string, position: number, mbid: string, name: string, join = ''): RecordingCredit =>
    ({ entity_mbid: rec, artist_mbid: mbid, credited_name: name, join_phrase: join, position })
  const run = (listens: AttributionListen[], credits: RecordingCredit[]) =>
    attributeListens(listens, buildCatalogue(listens, credits), DEFAULT_ATTRIBUTION)

  it('a bare import is attributed like the fully described play of the same track', () => {
    const rows = run([
      listen('bare', 'Wings', 'Maker'),
      listen('full', 'Wings', 'Maker, Guest', { recording_mbid: 'r1', sp_names: ['Maker', 'Guest'], sp_ids: ['https://open.spotify.com/artist/m', 'https://open.spotify.com/artist/g'], sp_release: ['Maker'] }),
    ], [credit('r1', 1, 'mk', 'Maker', ' feat. '), credit('r1', 2, 'gu', 'Guest', ', '), credit('r1', 3, 'kb', 'Keys')])
    const of = (id: string) => rows.filter(r => r.listen_id === id).map(r => [r.artist_key, r.role, r.credit])
    expect(of('bare')).toEqual(of('full'))
    expect(of('bare')).toEqual([['mk', 'primary', 0.9], ['gu', 'featured', 0.1], ['kb', 'contributor', 0]])
  })

  it('counts one artist once: unmapped plays and duplicate MusicBrainz IDs join up', () => {
    const rows = run([
      listen('a', 'One', 'Sid', { recording_mbid: 'r1', sp_names: ['Sid'], sp_ids: ['s1'] }),
      listen('b', 'Two', 'Sid', { recording_mbid: 'r2', sp_names: ['Sid'], sp_ids: ['s1'] }),
      listen('c', 'Three', 'SID'),
    ], [credit('r1', 1, 'id-1', 'Sid'), credit('r2', 1, 'id-2', 'Sid Marlow')])
    expect(new Set(rows.map(r => r.artist_key))).toEqual(new Set(['id-1']))
  })

  it('shares add up to one per play under either scheme', () => {
    const ls = [listen('a', 'X', 'A feat. B')]
    for (const scheme of ['normalized', 'independent'] as const) {
      const rows = attributeListens(ls, buildCatalogue(ls, []), { ...DEFAULT_ATTRIBUTION, scheme })
      expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1)
    }
  })
})
