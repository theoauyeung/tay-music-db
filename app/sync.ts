import { plural } from '@/app/components/editorial'

/** When the newest finished sync ended, or null if that cannot be read. */
export async function readLastSync(): Promise<string | null> {
  const s = await fetch('/api/sync/status', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
  return (s?.logs ?? []).find((l: { status: string; completed_at: string | null }) => l.status === 'completed' && l.completed_at)?.completed_at ?? null
}

/**
 * Where a period's statistics are read. The answer is kept at the edge for up to
 * an hour, and a sync cannot clear that copy, so the address names the sync: after
 * every sync, by the button or overnight, it is a new one.
 */
export const statsUrl = (period: string, offset: number, lastSync: string | null) =>
  `/api/stats/${period}?offset=${offset}${lastSync ? `&sync=${Date.parse(lastSync)}` : ''}`

/** What the button says afterwards. `newest`: the last play ListenBrainz has, in seconds. */
export function syncMessage({ imported, newest }: { imported: number; newest: number | null }, timeZone?: string): string {
  if (imported) return `Synced: ${plural(imported, 'new play')}`
  const last = newest ? ` The latest one there is from ${new Date(newest * 1000).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone })}.` : ''
  return `Synced: nothing new at ListenBrainz yet.${last} Plays can take an hour or two to get there.`
}
