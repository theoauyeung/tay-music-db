#!/usr/bin/env node
/**
 * Reconciliation worker — compares ListenBrainz source against Supabase.
 *
 * Runs two reconciliation passes:
 *   1. Rolling 7-day window (daily) — fast, catches recent issues
 *   2. Full history from Dec 14 2026 (weekly) — comprehensive, catches historical gaps
 *
 * For each pass:
 *   - Fetches all LB canonical events in the window
 *   - Fetches all stored canonical events from DB
 *   - Computes missing events (in LB but not in DB)
 *   - Computes unexpected duplicates in DB
 *   - Recovers missing events by running ingestBatch
 *   - Writes reconciliation_reports row
 *   - Exits with code 1 if unrecovered missing events remain
 *
 * Usage: npx tsx data/jobs/reconcile.ts [--mode=rolling|full|auto]
 *
 * Required environment variables: same as ingest.ts
 */

import { createWorkerClient, ingestBatch } from '@/data/listenbrainz/ingest'
import { groupByCanonical, normalizeEntry, EventIndex, isSameEvent } from '@/data/listenbrainz/canonicalize'
import { fetchListensPage, LISTENS_PAGE_SIZE } from '@/data/listenbrainz/client'
import type { LBListen } from '@/data/listenbrainz/types'
import { TRACKING_START_TS } from '@/analytics/site/periods'

// ─── Config ───────────────────────────────────────────────────────────────────

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const LB_USERNAME = process.env.LISTENBRAINZ_USERNAME!
const LB_TOKEN = process.env.LISTENBRAINZ_TOKEN!

const ROLLING_DAYS = 7
const MB_DELAY_MS = 1150

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
// auto: rolling on most days, full every Sunday
const MODE = (args['mode'] ?? 'auto') as 'rolling' | 'full' | 'auto'

// ─── LB fetch (all entries in window) ────────────────────────────────────────

function delay(ms: number) { return new Promise(r => setTimeout(r, ms)) }

async function fetchAllInWindow(minTs: number, maxTs: number): Promise<LBListen[]> {
  const all: LBListen[] = []
  let cursor = minTs

  while (cursor < maxTs) {
    await delay(MB_DELAY_MS)
    // Retries, then throws: stopping early would report the rest as missing.
    const listens = await fetchListensPage(cursor, maxTs)
    if (listens.length === 0) break
    all.push(...listens)
    if (listens.length < LISTENS_PAGE_SIZE) break
    cursor = Math.max(...listens.map(l => l.listened_at)) + 1
  }

  return all
}

// ─── Main reconciliation pass ─────────────────────────────────────────────────

type DB = ReturnType<typeof createWorkerClient>

async function runReconciliation(
  db: DB,
  windowStart: Date,
  windowEnd: Date,
  reportType: 'rolling_7d' | 'full_history'
): Promise<{ missing: number; recovered: number; duplicates: number }> {

  const startTs = Math.floor(windowStart.getTime() / 1000)
  const endTs = Math.floor(windowEnd.getTime() / 1000)

  console.log(`\nFetching LB entries: ${windowStart.toISOString()} → ${windowEnd.toISOString()}`)

  // ── LB side ───────────────────────────────────────────────────────────────
  const lbEntries = await fetchAllInWindow(startTs, endTs)
  console.log(`  LB raw entries: ${lbEntries.length}`)

  // Compare by EVENT identity (title + end time within EVENT_TOLERANCE_S), the
  // same rule ingest uses: one playback can appear in LB as several entries in
  // different mapping states or a second apart, which per-entry canonical keys
  // would count as separate events.
  const { representatives } = groupByCanonical(lbEntries.map(normalizeEntry))
  console.log(`  LB canonical events: ${representatives.length}`)

  // ── DB side (paginated: PostgREST caps responses at 1,000 rows) ───────────
  const dbListens: Array<{ id: string; listened_at: string; track_name: string }> = []
  for (let from = 0; ; from += 1000) {
    const { data } = await db
      .from('listens')
      .select('id, listened_at, track_name')
      .gte('listened_at', windowStart.toISOString())
      .lt('listened_at', windowEnd.toISOString())
      .order('listened_at').order('id')
      .range(from, from + 999)
    dbListens.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  console.log(`  DB canonical events: ${dbListens.length}`)

  const asEvent = (row: { listened_at: string; track_name: string }) =>
    ({ listenedAt: new Date(row.listened_at), trackName: row.track_name })

  // ── Find missing events ───────────────────────────────────────────────────
  // Each stored play answers for one LB event, the nearest one.
  const dbIndex = new EventIndex(dbListens, asEvent)
  const missingEntries: LBListen[] = []
  for (const rep of representatives) {
    if (!dbIndex.take(rep)) missingEntries.push(rep.rawPayload)
  }

  console.log(`  Missing from DB: ${missingEntries.length}`)

  // ── Detect duplicates in DB (same playback stored more than once) ─────────
  // Rows arrive ordered by time: a row that is the same playback as the start
  // of the current run of its title is a duplicate.
  const runStart = new Map<string, ReturnType<typeof asEvent>>()
  let duplicateCount = 0
  for (const row of dbListens) {
    const e = asEvent(row), title = row.track_name.toLowerCase().trim()
    const start = runStart.get(title)
    if (start && isSameEvent(start, e)) duplicateCount++
    else runStart.set(title, e)
  }
  if (duplicateCount > 0) console.warn(`  WARNING: ${duplicateCount} duplicate canonical events in DB`)

  // ── Recover missing events ────────────────────────────────────────────────
  let recoveredCount = 0
  if (missingEntries.length > 0) {
    // For each missing event, also fetch its pair (if any) so we can link raw entries
    console.log(`  Recovering ${missingEntries.length} missing events...`)
    const result = await ingestBatch(db, missingEntries)
    recoveredCount = result.canonicalEventsCreated
    console.log(`  Recovered: ${recoveredCount}`)
    if (result.errors.length > 0) {
      console.warn(`  Recovery warnings: ${result.errors.join(', ')}`)
    }
  }

  // ── Write reconciliation report ───────────────────────────────────────────
  const { count: dbRawCount, error: rawCountError } = await db
    .from('lb_raw_entries')
    .select('*', { count: 'exact', head: true })
    .gte('listened_at', windowStart.toISOString())
    .lt('listened_at', windowEnd.toISOString())
  if (rawCountError) console.warn(`  Raw entry count failed: ${rawCountError.message}`)

  await db.from('reconciliation_reports').upsert({
    report_date: new Date().toISOString().slice(0, 10),
    window_start: windowStart.toISOString(),
    window_end: windowEnd.toISOString(),
    report_type: reportType,
    lb_raw_count: lbEntries.length,
    lb_canonical_count: representatives.length,
    db_raw_count: dbRawCount ?? 0,
    db_canonical_count: dbListens.length,
    missing_count: missingEntries.length,
    duplicate_count: duplicateCount,
    recovered_count: recoveredCount,
    // Not measured: ListenBrainz's inserted_at is sometimes earlier than the
    // play itself, so it cannot date a late submission. The column is NOT NULL.
    source_delay_count: 0,
    status: 'completed',
    details: {
      missing_events: missingEntries.slice(0, 20).map(e => ({
        listened_at: e.listened_at,
        track: e.track_metadata.track_name,
        artist: e.track_metadata.artist_name,
      })),
    },
  }, { onConflict: 'report_date,report_type' })

  return { missing: missingEntries.length, recovered: recoveredCount, duplicates: duplicateCount }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Tay Music DB — Reconciliation Worker ===')
  console.log(`Started at: ${new Date().toISOString()}, mode: ${MODE}`)

  if (!SUPABASE_URL || !SERVICE_KEY || !LB_USERNAME || !LB_TOKEN) {
    console.error('Missing required environment variables')
    process.exit(1)
  }

  const db = createWorkerClient(SUPABASE_URL, SERVICE_KEY)
  const now = new Date()
  const dayOfWeek = now.getUTCDay()

  const runFull = MODE === 'full' || (MODE === 'auto' && dayOfWeek === 0)  // Sunday
  const runRolling = MODE === 'rolling' || MODE === 'auto'

  let totalMissing = 0
  let totalUnrecovered = 0

  if (runRolling) {
    const rollingStart = new Date(now.getTime() - ROLLING_DAYS * 24 * 60 * 60 * 1000)
    const r = await runReconciliation(db, rollingStart, now, 'rolling_7d')
    totalMissing += r.missing
    totalUnrecovered += r.missing - r.recovered
  }

  if (runFull) {
    console.log('\nRunning full-history reconciliation (since Dec 14 2026)...')
    const historyStart = new Date(TRACKING_START_TS * 1000)
    const r = await runReconciliation(db, historyStart, now, 'full_history')
    totalMissing += r.missing
    totalUnrecovered += r.missing - r.recovered
  }

  console.log(`\nReconciliation complete. Total missing: ${totalMissing}, Unrecovered: ${totalUnrecovered}`)

  // Exit with non-zero if unrecovered events remain (triggers GitHub Actions failure notification)
  if (totalUnrecovered > 0) {
    console.error(`${totalUnrecovered} events could not be recovered — manual investigation required`)
    process.exit(1)
  }
}

main().catch(err => {
  console.error('Unhandled error:', err)
  process.exit(1)
})
