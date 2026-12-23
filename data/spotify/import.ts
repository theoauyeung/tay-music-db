import { refreshFirstHeard } from './first-heard'
import { historyKey, matchStreams, trackIdOf, type StoredPlay } from './history'
import type { HistoryStream, ImportBatchResult } from './types'
import { fetchAll } from '@/data/database/fetch-all'
import { getAnalyticsConfigNumber } from '@/data/database/settings'
import { createServerClient } from '@/data/database/server'

export const MAX_BATCH = 2000

/** Thrown when the import must stop before writing anything from the batch. */
export class ImportRefused extends Error {}

const str = (v: unknown, max = 500) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null)

/** Trust nothing from the request body. */
export function parseBatch(raw: unknown): HistoryStream[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BATCH) throw new ImportRefused('Expected 1 to 2,000 streams')
  return raw.map(r => {
    const s = (r ?? {}) as Record<string, unknown>
    const ts = str(s.ts, 40), track = str(s.track, 1000), artist = str(s.artist, 1000)
    if (!ts || !Number.isFinite(Date.parse(ts)) || !track || !artist || typeof s.ms !== 'number' || !(s.ms > 0)) {
      throw new ImportRefused('A stream is missing its time, length, track or artist')
    }
    return {
      ts, ms: Math.round(s.ms), track, artist, album: str(s.album, 1000), uri: str(s.uri),
      start: str(s.start), end: str(s.end), skipped: typeof s.skipped === 'boolean' ? s.skipped : null,
    }
  })
}

export function historyRow(s: HistoryStream) {
  return {
    canonical_key: historyKey(s),
    listenbrainz_id: null,
    listened_at: new Date(s.ts).toISOString(),
    track_name: s.track,
    artist_name: s.artist,
    album_name: s.album,
    spotify_track_id: trackIdOf(s.uri),
    duration_ms: s.ms, // measured play time, not track length
    source: 'spotify_history',
    raw_data: { spotify_history: s },
  }
}

/**
 * In a stretch both sources cover, most stored plays must turn up in the
 * export. If they do not, the two are not lining up and adding the rest would
 * count plays twice.
 */
export function linesUp(stored: StoredPlay[], matchedIds: Set<string>, from: number, to: number): boolean {
  const inside = stored.filter(p => Date.parse(p.listened_at) >= from && Date.parse(p.listened_at) <= to)
  return inside.length < 20 || inside.filter(p => matchedIds.has(p.id)).length >= inside.length / 2
}

export async function importBatch(streams: HistoryStream[]): Promise<ImportBatchResult> {
  const db = createServerClient()
  const minMs = await getAnalyticsConfigNumber('spotify_import.min_ms_played', 30_000)

  const times = streams.map(s => Date.parse(s.ts))
  const from = Math.min(...times), to = Math.max(...times)
  const pad = 60 * 60_000 // a play may have been logged at its start
  const stored = await fetchAll<StoredPlay & { duration_ms: number | null; raw_data: Record<string, unknown> | null }>(() => db.from('listens')
    .select('id, listened_at, track_name, spotify_track_id, duration_ms, raw_data')
    .neq('source', 'spotify_history')
    .gte('listened_at', new Date(from - pad).toISOString()).lte('listened_at', new Date(to + pad).toISOString())
    .order('listened_at').order('id'))

  const timed = streams.map(s => ({ ts: s.ts, ms: s.ms, track: s.track, trackId: trackIdOf(s.uri) }))
  // Only exact times show that the sources line up; a loose match would hide a shifted clock
  const exact = matchStreams(timed, stored, false)
  const matched = matchStreams(timed, stored)
  if (!linesUp(stored, new Set([...exact.values()].map(p => p.id)), from, to)) {
    throw new ImportRefused('Most plays already in the archive are missing from this file for the same dates, so adding the rest could count plays twice. Nothing was added from this part.')
  }

  // A matched play keeps its ListenBrainz data and gains Spotify's own end and play time.
  const byId = new Map(stored.map(p => [p.id, p]))
  const measured = (s: HistoryStream) => ({ ts: s.ts, ms: s.ms })
  const updates = [...matched].filter(([i, p]) => {
    const known = byId.get(p.id)?.raw_data?.spotify_history as { ts?: string; ms?: number } | undefined
    return known?.ts !== streams[i].ts || known?.ms !== streams[i].ms
  })
  for (let i = 0; i < updates.length; i += 10) {
    const done = await Promise.all(updates.slice(i, i + 10).map(([si, p]) =>
      db.from('listens').update({
        duration_ms: streams[si].ms, raw_data: { ...byId.get(p.id)?.raw_data, spotify_history: measured(streams[si]) },
      }).eq('id', p.id)))
    const failed = done.find(r => r.error)
    if (failed?.error) throw new Error(`Updating play times failed: ${failed.error.message}`)
  }

  const rest = streams.filter((_, i) => !matched.has(i))
  const rows = rest.filter(s => s.ms >= minMs).map(historyRow)
  let added = 0
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await db.from('listens')
      .upsert(rows.slice(i, i + 500), { onConflict: 'canonical_key', ignoreDuplicates: true }).select('id')
    if (error) throw new Error(`Adding plays failed: ${error.message}`)
    added += data?.length ?? 0
  }
  return { received: streams.length, matched: matched.size, added, short: rest.length - rows.length, repeated: rows.length - added }
}

/** After the last batch: first-heard dates for "new" counts, and the sync log. */
export async function finishImport(added: number): Promise<void> {
  const db = createServerClient()
  await refreshFirstHeard(db)
  const now = new Date().toISOString()
  const { error } = await db.from('sync_log').insert({ sync_type: 'spotify_import', status: 'completed', completed_at: now, listens_imported: added })
  if (error) throw new Error(error.message)
}
