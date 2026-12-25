import { describe, it, expect } from 'vitest'
import { deezerLoader, isDeezerImage, normalizeImageUrl, isOptimizableImageUrl, IMAGE_REMOTE_PATTERNS } from '@/data/artwork/hosts'
import nextConfig from '@/next.config'

// Real URL shapes produced by each provider in the catalog.
const PROVIDER_SAMPLES = {
  deezer: 'https://cdn-images.dzcdn.net/images/artist/4bf3bc8291361eb562d188c2b92b7b86/1000x1000-000000-80-0-0.jpg',
  deezerAlt: 'https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000-000000-80-0-0.jpg',
  caa: 'https://coverartarchive.org/release/ed286309-6e64-48e3-835b-61aaf86cdb86/39250165476-500.jpg',
  caaRedirect: 'https://ia800300.us.archive.org/1/items/mbid-x/mbid-x-1-500.jpg',
  itunes: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/bb/cc/source/1000x1000bb.jpg',
  wikimedia: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
}

describe('normalizeImageUrl', () => {
  it('upgrades http CAA thumbnails to https', () => {
    expect(normalizeImageUrl('http://coverartarchive.org/release/a77e/18093308052-250.jpg'))
      .toBe('https://coverartarchive.org/release/a77e/18093308052-250.jpg')
  })
  it('leaves https untouched', () => {
    expect(normalizeImageUrl(PROVIDER_SAMPLES.deezer)).toBe(PROVIDER_SAMPLES.deezer)
  })
  it('returns null for empty or unparseable input', () => {
    expect(normalizeImageUrl(null)).toBeNull()
    expect(normalizeImageUrl('')).toBeNull()
    expect(normalizeImageUrl('not a url')).toBeNull()
  })
})

describe('Deezer photos', () => {
  it('are asked for in a size Deezer has, not through the optimizer', () => {
    expect(isDeezerImage(PROVIDER_SAMPLES.deezer) && isDeezerImage(PROVIDER_SAMPLES.deezerAlt)).toBe(true)
    expect(isDeezerImage(PROVIDER_SAMPLES.itunes)).toBe(false)
    expect([96, 384, 1920].map(width => deezerLoader({ src: PROVIDER_SAMPLES.deezer, width }).match(/\/(\d+x\d+)-/)![1])).toEqual(['250x250', '500x500', '1000x1000'])
  })
})

describe('image host allowlist', () => {
  for (const [provider, url] of Object.entries(PROVIDER_SAMPLES)) {
    it(`allows ${provider} images through the optimizer`, () => {
      expect(isOptimizableImageUrl(url)).toBe(true)
    })
  }
  it('rejects unknown hosts (they must render unoptimized, not break)', () => {
    expect(isOptimizableImageUrl('https://example.com/a.jpg')).toBe(false)
  })
  it('rejects http even for known hosts', () => {
    expect(isOptimizableImageUrl('http://coverartarchive.org/x.jpg')).toBe(false)
  })
  it('next.config uses the shared allowlist', () => {
    expect(nextConfig.images?.remotePatterns).toEqual(IMAGE_REMOTE_PATTERNS)
  })
})
