import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { denyUnlessAdmin } from '@/app/auth'
import { createServerClient } from '@/data/database/server'
import { ingestBatch } from '@/data/listenbrainz/ingest'
import { fetchListens, delay } from '@/data/listenbrainz/client'
import { TRACKING_START_TS } from '@/analytics/site/periods'

const OVERLAP_SECONDS = 7 * 24 * 60 * 60  // 7-day rolling overlap

export async function POST(req: Request) {
  const denied = denyUnlessAdmin(req)
  if (denied) return denied

  const db = createServerClient()

  // Guard: reject if a sync is already running (within last 10 min)
  const { data: running } = await db
    .from('sync_log')
    .select('id')
    .eq('status', 'running')
    .gt('started_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())
    .single()

  if (running) {
    return NextResponse.json({ error: 'Sync already in progress' }, { status: 409 })
  }

  const { data: logEntry } = await db
    .from('sync_log')
    .insert({ sync_type: 'incremental', status: 'running' })
    .select()
    .single()
  const logId = logEntry?.id

  let totalRaw = 0
  let totalCanonical = 0
  let maxTsSynced: number | null = null
  let errorMessage: string | null = null

  try {
    // Get cursor — apply rolling overlap to catch delayed scrobbles
    const { data: lastSync } = await db
      .from('sync_log')
      .select('max_ts_synced')
      .eq('status', 'completed')
      .not('max_ts_synced', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(1)
      .single()

    const rawCursor = lastSync?.max_ts_synced ?? TRACKING_START_TS
    let pageMinTs = Math.max(TRACKING_START_TS, rawCursor - OVERLAP_SECONDS)

    while (true) {
      await delay()
      const response = await fetchListens(pageMinTs)
      const listens = response.payload.listens

      if (listens.length === 0) break

      const batchResult = await ingestBatch(db, listens)
      totalRaw += batchResult.rawEntriesUpserted
      totalCanonical += batchResult.canonicalEventsCreated

      const pageMax = Math.max(...listens.map(l => l.listened_at))
      if (maxTsSynced === null || pageMax > maxTsSynced) maxTsSynced = pageMax

      if (listens.length < 1000) break
      pageMinTs = pageMax
    }
  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err)
    console.error('Sync error:', errorMessage)
  }

  if (logId) {
    await db.from('sync_log').update({
      status: errorMessage ? 'failed' : 'completed',
      completed_at: new Date().toISOString(),
      listens_imported: totalCanonical,
      max_ts_synced: maxTsSynced,
      error_message: errorMessage,
    }).eq('id', logId)
  }

  // Invalidate Next.js route cache so the dashboard reflects new data immediately.
  // Also without new plays: a stored one may have been matched to its recording.
  if (!errorMessage && totalRaw > 0) {
    revalidatePath('/', 'layout')
  }

  return NextResponse.json({
    imported: totalCanonical,
    rawEntries: totalRaw,
    maxTsSynced,
    error: errorMessage,
  })
}

