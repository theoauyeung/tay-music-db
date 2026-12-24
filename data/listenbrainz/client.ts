import type { LBListen, LBListensResponse, LBExportStatus } from './types'

const BASE_URL = 'https://api.listenbrainz.org'
const USERNAME = process.env.LISTENBRAINZ_USERNAME!
const TOKEN = process.env.LISTENBRAINZ_TOKEN!
const RATE_LIMIT_MS = 1100 // 1 req/sec + buffer

function headers() {
  return {
    'Authorization': `Token ${TOKEN}`,
    'User-Agent': 'TheListeningArchive/0.1 (https://tay-music-db.vercel.app)',
  }
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { ...headers(), ...(options?.headers ?? {}) },
  })
  if (!res.ok) {
    throw new Error(`ListenBrainz API error ${res.status}: ${path}`)
  }
  return res.json() as Promise<T>
}

// Delay between paginated requests to respect 1 req/sec rate limit
export function delay(ms = RATE_LIMIT_MS) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// Fetch a page of listens. min_ts = only listens AFTER this UNIX timestamp.
export async function fetchListens(minTs?: number, count = 1000): Promise<LBListensResponse> {
  const params = new URLSearchParams({ count: String(count) })
  if (minTs !== undefined) params.set('min_ts', String(minTs))
  return apiFetch<LBListensResponse>(`/1/user/${USERNAME}/listens?${params}`)
}

// Trigger a data export and return export_id
export async function requestExport(startTime?: number): Promise<string> {
  const body: Record<string, number> = {}
  if (startTime !== undefined) body.start_time = startTime

  const res = await apiFetch<{ export_id: string }>('/1/export/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return res.export_id
}

export async function getExportStatus(exportId: string): Promise<LBExportStatus> {
  return apiFetch<LBExportStatus>(`/1/export/${exportId}`)
}

export async function downloadExport(exportId: string): Promise<ArrayBuffer> {
  const res = await fetch(`${BASE_URL}/1/export/${exportId}/download`, { headers: headers() })
  if (!res.ok) throw new Error(`Export download failed: ${res.status}`)
  return res.arrayBuffer()
}

// Poll export until completed or failed (max 30 minutes)
export async function pollExportUntilReady(exportId: string): Promise<LBExportStatus> {
  const maxAttempts = 180 // 180 × 10s = 30 min
  for (let i = 0; i < maxAttempts; i++) {
    const status = await getExportStatus(exportId)
    if (status.status === 'completed') return status
    if (status.status === 'failed') throw new Error(`Export ${exportId} failed`)
    await delay(10_000) // poll every 10 seconds
  }
  throw new Error(`Export ${exportId} did not complete within 30 minutes`)
}

const PAGE_SIZE = 1000
const MAX_RETRIES = 8 // about 8 minutes of waiting in all: outages outlast one (24 December 2026)
const RETRY_BASE_MS = 2000

/**
 * One page of listens (up to 1,000) from min_ts, for the daily jobs. Retries a
 * dropped connection, an error status or an unreadable reply (such as a browser
 * check page) with growing waits, and throws if every attempt fails, so a
 * caller never mistakes a failed request for a short page.
 */
export async function fetchListensPage(minTs: number, maxTs?: number, retryBaseMs = RETRY_BASE_MS): Promise<LBListen[]> {
  const params = new URLSearchParams({ count: String(PAGE_SIZE), min_ts: String(minTs) })
  if (maxTs !== undefined) params.set('max_ts', String(maxTs))
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${BASE_URL}/1/user/${process.env.LISTENBRAINZ_USERNAME}/listens?${params}`, {
        headers: { 'Authorization': `Token ${process.env.LISTENBRAINZ_TOKEN}`, 'User-Agent': 'TayMusicDB/0.1 (https://tay-music-db.vercel.app)' },
      })
      if (res.status === 429) {
        const wait = parseInt(res.headers.get('Retry-After') ?? '60')
        console.log(`  Rate limited, waiting ${wait}s`)
        await delay(wait * 1000)
        attempt--
        continue
      }
      if (!res.ok) throw new Error(`LB API ${res.status}`)
      const data = await res.json() as { payload: { listens: LBListen[] } }
      return data.payload.listens
    } catch (err) {
      if (attempt >= MAX_RETRIES) throw err
      const wait = retryBaseMs * 2 ** attempt
      // "fetch failed" says nothing on its own; the reason is in its cause
      const cause = (err as { cause?: { code?: string; message?: string } }).cause
      const reason = cause?.code ?? cause?.message
      console.log(`  Retry ${attempt + 1}/${MAX_RETRIES} after ${wait}ms: ${(err as Error).message}${reason ? ` (${reason})` : ''}`)
      await delay(wait)
    }
  }
}

export const LISTENS_PAGE_SIZE = PAGE_SIZE
