/** Calls to the editing endpoints. A `Failed` message can be shown as it is. */
export class Failed extends Error { constructor(message: string, readonly status: number) { super(message) } }

export async function call<T>(path: string, body?: unknown, o: { method?: string; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/about/${path}`, { method: o.method ?? (body === undefined ? 'GET' : 'POST'), signal: o.signal, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  } catch (e) {
    if (o.signal?.aborted) throw e
    throw new Failed('There is no connection right now.', 0)
  }
  const answer = await res.json().catch(() => null)
  if (!res.ok) throw new Failed(answer?.error ?? 'That did not work. Please try again.', res.status)
  return answer as T
}
export const message = (e: unknown) => (e instanceof Failed ? e.message : 'That did not work. Please try again.')
