import { beforeEach, describe, it, expect } from 'vitest'
import { FakeDb } from '@/data/database/memory'
import { AlbumRules, looksMisfiled, parseReleaseGroupRef } from '@/data/musicbrainz/album-choice'
import { applyAlbumRules, type StoredPlay } from '@/data/musicbrainz/file-albums'
import { ingestBatch } from '@/data/listenbrainz/ingest'
import type { LBListen } from '@/data/listenbrainz/types'

const COMPILATION = 'rg-rough-trade', ALBUM = 'rg-we-will', SINGLE = 'rg-space-invader'
const play = (over: Partial<StoredPlay> = {}): StoredPlay => ({
  id: 'p1', artist_name: 'The Avalanches', album_name: 'We Will Always Love You', spotify_album_id: 'sp-we-will',
  release_mbid: null, release_group_mbid: COMPILATION, release_mbid_specific: null, lb_release_group: COMPILATION, ...over,
})
const link = { spotify_album_id: 'sp-we-will', release_group_mbid: ALBUM, release_mbid: 'rel-we-will' }

describe('choosing the album', () => {
  it('follows the Spotify album over ListenBrainz’s compilation', () => {
    expect(new AlbumRules([], [link]).choose(play())).toEqual({ release_group_mbid: ALBUM, release_mbid_specific: 'rel-we-will', chosen_by: 'spotify' })
  })

  it('keeps ListenBrainz’s mapping when MusicBrainz has no link for the Spotify album', () => {
    const rules = new AlbumRules([], [{ spotify_album_id: 'sp-we-will', release_group_mbid: null, release_mbid: null }])
    expect(rules.choose(play())).toMatchObject({ release_group_mbid: COMPILATION, chosen_by: 'listenbrainz' })
  })

  it('an override wins, by Spotify album or by artist and album name', () => {
    expect(new AlbumRules([{ spotify_album_id: 'sp-we-will', artist_name: null, album_name: null, release_group_mbid: 'rg-x' }], [link])
      .choose(play())).toMatchObject({ release_group_mbid: 'rg-x', chosen_by: 'override' })
    const byName = new AlbumRules([{ spotify_album_id: null, artist_name: 'the avalanches', album_name: 'WE WILL ALWAYS LOVE YOU', release_group_mbid: 'rg-y' }], [])
    expect(byName.choose(play({ spotify_album_id: null }))).toMatchObject({ release_group_mbid: 'rg-y', chosen_by: 'override' })
  })
})

describe('looksMisfiled', () => {
  it('flags another album or a compilation', () => {
    expect(looksMisfiled('We Will Always Love You', 'Rough Trade Shops: Counter Culture 20', ['Compilation'])).toBe(true)
    expect(looksMisfiled('Substance', 'Power, Corruption & Lies', [])).toBe(true)
    expect(looksMisfiled('Modal Soul', 'Free Soul Nujabes: Second Collection', ['Compilation'])).toBe(true)
  })

  it('lets editions, featured guests and spelling pass', () => {
    expect(looksMisfiled('Cherry Bomb + Instrumentals', 'Cherry Bomb', [])).toBe(false)
    expect(looksMisfiled('Space Cowboy (Remixes)', 'Space Cowboy', [])).toBe(false)
    expect(looksMisfiled('DANGER DANGER (feat. Skepta)', 'DANGER DANGER', [])).toBe(false)
    expect(looksMisfiled("(What's The Story) Morning Glory?", '(What’s the Story) Morning Glory?', [])).toBe(false)
    expect(looksMisfiled('Luv(sic) hexalogy', 'Luv(sic) Hexalogy', ['Compilation'])).toBe(false)
  })
})

describe('parseReleaseGroupRef', () => {
  it('reads links and bare ids', () => {
    const id = '018d0594-ed5e-48db-8aa3-3730f8e5c848'
    expect(parseReleaseGroupRef(`https://musicbrainz.org/release-group/${id}`)).toEqual({ kind: 'release-group', id })
    expect(parseReleaseGroupRef(`https://musicbrainz.org/release/${id}/cover-art`)).toEqual({ kind: 'release', id })
    expect(parseReleaseGroupRef(id.toUpperCase())).toEqual({ kind: 'release-group', id })
    expect(parseReleaseGroupRef('Substance')).toBeNull()
  })
})

describe('refiling stored plays', () => {
  let db: FakeDb
  beforeEach(() => { db = new FakeDb() })

  it('moves plays to the linked album, marks them exact, and re-enriches both albums', async () => {
    const p = play()
    db.tables.listens = [{ ...p, listened_at: 'x', track_name: 'Running Red Lights', source: 'listenbrainz', canonical_key: 'k' }]
    expect(await applyAlbumRules(db, [p], new AlbumRules([], [link]))).toBe(1)
    expect(db.rows('listens')[0]).toMatchObject({ release_group_mbid: ALBUM, release_mbid_specific: 'rel-we-will', attribution_confidence: 'exact' })
    expect(db.rows('enrichment_jobs').map(j => j.entity_id).sort()).toEqual([ALBUM, COMPILATION].sort())
  })

  it('leaves plays already filed correctly alone', async () => {
    const p = play({ release_group_mbid: ALBUM, release_mbid_specific: 'rel-we-will' })
    expect(await applyAlbumRules(db, [p], new AlbumRules([], [link]))).toBe(0)
    expect(db.rows('enrichment_jobs')).toHaveLength(0)
  })

  it('puts plays back on ListenBrainz’s mapping when an override is removed', async () => {
    const p = play({ spotify_album_id: null, release_group_mbid: 'rg-override' })
    db.tables.listens = [{ ...p }]
    await applyAlbumRules(db, [p], new AlbumRules([], []))
    expect(db.rows('listens')[0].release_group_mbid).toBe(COMPILATION)
  })
})

describe('ingest', () => {
  it('files a new play under the linked album straight away', async () => {
    const db = new FakeDb()
    db.tables.spotify_album_links = [{ spotify_album_id: '6bOMS9jFygNNFyzn8YVpq5', release_group_mbid: SINGLE, release_mbid: 'rel-si' }]
    await ingestBatch(db as never, [{
      listened_at: Date.UTC(2026, 11, 16) / 1000, recording_msid: 'm1',
      track_metadata: {
        track_name: 'SPACE INVADER', artist_name: 'KAYTRANADA', release_name: 'SPACE INVADER',
        mbid_mapping: { recording_mbid: 'rec', release_group_mbid: 'rg-aint-no-damn-way' },
        additional_info: { submission_client: 'listenbrainz', spotify_album_id: 'https://open.spotify.com/album/6bOMS9jFygNNFyzn8YVpq5' },
      },
    } as unknown as LBListen])
    expect(db.rows('listens')[0]).toMatchObject({ release_group_mbid: SINGLE, release_mbid_specific: 'rel-si', attribution_confidence: 'exact' })
  })
})
