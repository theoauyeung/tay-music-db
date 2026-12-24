#!/usr/bin/env node
/**
 * Standalone ingestion worker — runs directly in GitHub Actions.
 *
 * Fetches ALL available listens from ListenBrainz using:
 *   - Timestamp-based pagination (oldest-first from TRACKING_START)
 *   - Rolling 7-day overlap to recover delayed scrobbles
 *   - Retry with exponential backoff on API errors
 *   - Cursor only advances after successful DB write
 *
 * Usage:
 *   npx tsx data/jobs/ingest.ts
 *
 * Required environment variables:
 *   NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   LISTENBRAINZ_USERNAME
 *   LISTENBRAINZ_TOKEN
 */

import { createWorkerClient, ingestBatch } from '@/data/listenbrainz/ingest'
import { fetchListensPage, LISTENS_PAGE_SIZE } from '@/data/listenbrainz/client'
import { TRACKING_START_TS } from '@/analytics/site/periods'

// ─── Config ───────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const LB_USERNAME = process.env.LISTENBRAINZ_USERNAME!
const LB_TOKEN = process.env.LISTENBRAINZ_TOKEN!

// Rolling overlap: always re-fetch the last N days to recover delayed scrobbles
const OVERLAP_SECONDS = 7 * 24 * 60 * 60  // 7 days

// LB rate limit: max 1 req/sec
const LB_DELAY_MS = 1150
const MAX_PAGE_SIZE = LISTENS_PAGE_SIZE

// ─── LB API: fetchListensPage in data/listenbrainz/client.ts ─────────────────

function delay(ms: number) {
  return new Promise(r => setTimeout(r, ms))
}

// ─── Sync cursor management ───────────────────────────────────────────────────

async function getLastSyncCursor(db: ReturnType<typeof createWorkerClient>): Promise<number> {
  const { data } = await db
    .from('sync_log')
    .select('max_ts_synced')
    .eq('status', 'completed')
    .not('max_ts_synced', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(1)
    .single()

  if (data?.max_ts_synced) {
    // Apply rolling overlap: re-sync from (cursor - 7 days) to catch delayed scrobbles
    return Math.max(TRACKING_START_TS, data.max_ts_synced - OVERLAP_SECONDS)
  }
  return TRACKING_START_TS
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Tay Music DB — Ingestion Worker ===')
  console.log(`Started at: ${new Date().toISOString()}`)

  if (!SUPABASE_URL || !SERVICE_KEY || !LB_USERNAME || !LB_TOKEN) {
    console.error('Missing required environment variables')
    process.exit(1)
  }

  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)

  // Record start in sync_log
  const { data: logEntry } = await db
    .from('sync_log')
    .insert({ sync_type: 'incremental', status: 'running' })
    .select()
    .single()
  const logId = logEntry?.id

  const syncStart = Date.now()
  let totalRaw = 0
  let totalCanonical = 0
  let totalErrors = 0
  let maxTsSynced: number | null = null
  let errorMessage: string | null = null

  try {
    const fromTs = await getLastSyncCursor(db)
    const nowTs = Math.floor(Date.now() / 1000)

    console.log(`Fetching from ${new Date(fromTs * 1000).toISOString()} to now`)
    console.log(`(includes ${OVERLAP_SECONDS / 86400}-day overlap for delayed scrobbles)`)

    let pageMinTs = fromTs
    let pageCount = 0

    while (true) {
      await delay(LB_DELAY_MS)

      console.log(`\nPage ${pageCount + 1}: min_ts=${pageMinTs} (${new Date(pageMinTs * 1000).toISOString()})`)
      const listens = await fetchListensPage(pageMinTs)

      if (listens.length === 0) {
        console.log('  No more listens — ingestion complete')
        break
      }

      console.log(`  Fetched ${listens.length} entries from LB`)

      // Ingest this batch
      const batchResult = await ingestBatch(db, listens)
      totalRaw += batchResult.rawEntriesUpserted
      totalCanonical += batchResult.canonicalEventsCreated
      totalErrors += batchResult.errors.length

      if (batchResult.errors.length > 0) {
        console.warn(`  Warnings: ${batchResult.errors.join(', ')}`)
      }

      console.log(`  Raw upserted: ${batchResult.rawEntriesUpserted}, New plays: ${batchResult.canonicalEventsCreated}, Already stored: ${batchResult.canonicalEventsUpdated}, Jobs: ${batchResult.enrichmentJobsEnqueued}`)

      // Track max timestamp seen (for cursor advancement)
      const pageMax = Math.max(...listens.map(l => l.listened_at))
      if (maxTsSynced === null || pageMax > maxTsSynced) maxTsSynced = pageMax

      pageCount++

      // Advance cursor to oldest timestamp on this page + 1
      // (LB returns newest-first within the range; oldest is last in array)
      const pageMin = Math.min(...listens.map(l => l.listened_at))
      if (listens.length < MAX_PAGE_SIZE) {
        // Got less than a full page — we've reached the present
        break
      }
      // Full page: continue from just past the oldest entry on this page
      pageMinTs = pageMax  // next page fetches newer than the most recent on this page
    }

    console.log(`\nIngestion complete in ${((Date.now() - syncStart) / 1000).toFixed(1)}s`)
    console.log(`Total: raw=${totalRaw}, new=${totalCanonical}, errors=${totalErrors}`)

  } catch (err) {
    errorMessage = err instanceof Error ? err.message : String(err)
    console.error(`Fatal error: ${errorMessage}`)
  }

  // Update sync_log
  if (logId) {
    await db.from('sync_log').update({
      status: errorMessage ? 'failed' : 'completed',
      completed_at: new Date().toISOString(),
      listens_imported: totalCanonical,
      max_ts_synced: maxTsSynced,
      error_message: errorMessage,
    }).eq('id', logId)
  }

  if (errorMessage) process.exit(1)
}

main().catch(err => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
