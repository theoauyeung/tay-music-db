import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  extractDeezerIdFromMB,
  isDeezerPlaceholder,
  scaleDeezerUrl,
  findDeezerArtistByName,
  getDeezerArtistPhoto,
} from '@/data/artwork/deezer'
import { scaleItunesUrl } from '@/data/artwork/itunes'
import { checkImageUrl } from '@/data/jobs/enrich'

describe('extractDeezerIdFromMB', () => {
  it('extracts Deezer ID from streaming URL relation', () => {
    const rels = [
      { type: 'streaming music', url: { resource: 'https://www.deezer.com/artist/1350335' } },
      { type: 'social network', url: { resource: 'https://twitter.com/frankocean' } },
    ]
    expect(extractDeezerIdFromMB(rels)).toBe('1350335')
  })

  it('extracts ID 27 from deezer.com/artist/27', () => {
    const rels = [
      { type: 'streaming music', url: { resource: 'https://www.deezer.com/artist/27' } },
    ]
    expect(extractDeezerIdFromMB(rels)).toBe('27')
  })

  it('returns null when no Deezer relation exists', () => {
    const rels = [{ type: 'social network', url: { resource: 'https://twitter.com/artist' } }]
    expect(extractDeezerIdFromMB(rels)).toBeNull()
  })

  it('returns null for empty relations', () => {
    expect(extractDeezerIdFromMB([])).toBeNull()
  })
})

describe('isDeezerPlaceholder', () => {
  it('detects empty-hash placeholder (e-cdns-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://e-cdns-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg'
    )).toBe(true)
  })

  it('detects empty-hash placeholder (cdn-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://cdn-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg'
    )).toBe(true)
  })

  it('accepts real photo URL (e-cdns-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://e-cdns-images.dzcdn.net/images/artist/abc123def456/1000x1000-000000-80-0-0.jpg'
    )).toBe(false)
  })

  it('accepts real photo URL (cdn-images host)', () => {
    expect(isDeezerPlaceholder(
      'https://cdn-images.dzcdn.net/images/artist/882155c08dc31d6464d6d580083c968c/1000x1000-000000-80-0-0.jpg'
    )).toBe(false)
  })
})

describe('scaleDeezerUrl', () => {
  it('replaces size segment with 1000x1000', () => {
    const url = 'https://cdn-images.dzcdn.net/images/artist/abc/250x250-000000-80-0-0.jpg'
    expect(scaleDeezerUrl(url)).toContain('1000x1000')
  })

  it('replaces 56x56 suffix with 1000x1000', () => {
    const url = 'https://e-cdns-images.dzcdn.net/images/artist/abc123/56x56-000000-80-0-0.jpg'
    const result = scaleDeezerUrl(url)
    expect(result).toBe('https://e-cdns-images.dzcdn.net/images/artist/abc123/1000x1000-000000-80-0-0.jpg')
  })
})

describe('checkImageUrl', () => {
  let originalFetch: typeof globalThis.fetch

  beforeEach(() => {
    originalFetch = globalThis.fetch
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it('returns "broken" when HEAD returns 404', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({ status: 404 } as Response)
    const result = await checkImageUrl('https://example.com/image.jpg')
    expect(result).toBe('broken')
  })

  it('returns "broken" when Deezer sends its silhouette instead', async () => {
    const at = (hash: string) => `https://cdn-images.dzcdn.net/images/artist/${hash}/1000x1000-000000-80-0-0.jpg`
    globalThis.fetch = vi.fn().mockResolvedValueOnce({ status: 200, url: at('d41d8cd98f00b204e9800998ecf8427e') } as Response)
    expect(await checkImageUrl(at('abc'))).toBe('broken')
    globalThis.fetch = vi.fn().mockResolvedValueOnce({ status: 200, url: at('abc') } as Response)
    expect(await checkImageUrl(at('abc'))).toBe('ok')
  })
})

describe('itunes', () => {
  it('scaleItunesUrl replaces 100x100bb.jpg with 1000x1000bb.jpg', () => {
    const url = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/100x100bb.jpg'
    expect(scaleItunesUrl(url)).toBe(
      'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/1000x1000bb.jpg'
    )
  })

  it('scaleItunesUrl leaves a URL that already has 1000x1000 unchanged', () => {
    const url = 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/abc/front.jpg/1000x1000bb.jpg'
    expect(scaleItunesUrl(url)).toBe(url)
  })
})

describe('deezer identity edge cases', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('name mismatch returns null', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{
          id: 123,
          name: 'Taylor Swift',
          picture_xl: 'https://e-cdns-images.dzcdn.net/images/artist/abc123/1000x1000-000000-80-0-0.jpg',
        }],
      }),
    }))
    // 'Taylor Swift' !== 'taylor swift feat. ed sheeran' (case-insensitive), so null expected
    const result = await findDeezerArtistByName('taylor swift feat. ed sheeran')
    expect(result).toBeNull()
  })

  it('placeholder photo returns null even when name matches', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{
          id: 456,
          name: 'Some Artist',
          picture_xl: 'https://e-cdns-images.dzcdn.net/images/artist//1000x1000-000000-80-0-0.jpg',
        }],
      }),
    }))
    const result = await findDeezerArtistByName('Some Artist')
    expect(result).toBeNull()
  })

  it('verified path uses MB relation artist-by-ID URL, not name search', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 27,
        name: 'Daft Punk',
        picture_xl: 'https://e-cdns-images.dzcdn.net/images/artist/abc123/1000x1000-000000-80-0-0.jpg',
        link: 'https://www.deezer.com/artist/27',
      }),
    }))

    const mbRelations = [
      { type: 'free streaming', url: { resource: 'https://www.deezer.com/artist/27' } },
    ]
    const result = await getDeezerArtistPhoto('Daft Punk', mbRelations)

    // Verify fetch was called with the artist-by-ID URL, not the search URL
    const mockFetch = globalThis.fetch as ReturnType<typeof vi.fn>
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.deezer.com/artist/27',
      expect.objectContaining({ headers: expect.anything() })
    )

    expect(result).not.toBeNull()
    expect(result!.confidence).toBe('verified')
    expect(result!.deezerId).toBe('27')
  })
})
