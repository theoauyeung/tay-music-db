import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchListensPage } from '@/data/listenbrainz/client'

const page = (n: number) => new Response(JSON.stringify({ payload: { listens: Array.from({ length: n }, (_, i) => ({ listened_at: i })) } }))
const dropped = () => Promise.reject(new TypeError('fetch failed'))

afterEach(() => vi.unstubAllGlobals())
vi.spyOn(console, 'log').mockImplementation(() => {})

describe('fetchListensPage', () => {
  it('retries a dropped connection (21 December 2026)', async () => {
    const fetch = vi.fn().mockImplementationOnce(dropped).mockResolvedValueOnce(page(3))
    vi.stubGlobal('fetch', fetch)
    expect(await fetchListensPage(1, 2, 1)).toHaveLength(3)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('retries an error status and a browser check page', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response('<html>Verifying your browser</html>'))
      .mockResolvedValueOnce(page(1))
    vi.stubGlobal('fetch', fetch)
    expect(await fetchListensPage(1, undefined, 1)).toHaveLength(1)
  })

  it('throws after the last attempt instead of returning a short page', async () => {
    const fetch = vi.fn().mockImplementation(dropped)
    vi.stubGlobal('fetch', fetch)
    await expect(fetchListensPage(1, 2, 1)).rejects.toThrow('fetch failed')
    expect(fetch).toHaveBeenCalledTimes(6)
  })
})
