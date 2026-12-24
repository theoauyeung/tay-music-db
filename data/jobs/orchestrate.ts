#!/usr/bin/env node
/**
 * Daily workflow orchestrator — coordinates all background processing stages.
 *
 * Stage execution order (each stage is independently recoverable):
 *   1. Ingest    — fetch and store all new LB listening events
 *   2. Reconcile — verify completeness, recover missing events
 *   3. Enrich    — process metadata jobs (MB, CAA, TheAudioDB)
 *   4. Ingest and reconcile once more, if either failed
 *   5. History   — artists of imported Spotify plays, within a time limit
 *
 * A stage failure does NOT abort subsequent stages unless explicitly noted.
 * Ingestion and reconciliation failures ARE logged and surfaced.
 *
 * Usage: npx tsx data/jobs/orchestrate.ts
 */

import { execFileSync } from 'child_process'
import path from 'path'
import { fileURLToPath } from 'url'

const __dir = path.dirname(fileURLToPath(import.meta.url))
const __root = path.resolve(__dir, '../..')
const tsxBin = path.join(__root, 'node_modules', '.bin', 'tsx')
const tsconfigWorkers = path.join(__root, 'tsconfig.workers.json')

interface StageResult {
  stage: string
  success: boolean
  durationMs: number
  error?: string
}

function runStage(name: string, script: string, extraArgs: string[] = []): StageResult {
  const start = Date.now()
  console.log(`\n${'─'.repeat(60)}`)
  console.log(`Stage: ${name}`)
  console.log(`${'─'.repeat(60)}`)

  try {
    execFileSync(
      tsxBin,
      ['--tsconfig', tsconfigWorkers, path.join(__dir, script), ...extraArgs],
      { stdio: 'inherit', env: { ...process.env } }
    )
    return { stage: name, success: true, durationMs: Date.now() - start }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    console.error(`\n✗ Stage "${name}" failed: ${error}`)
    return { stage: name, success: false, durationMs: Date.now() - start, error }
  }
}

async function main() {
  const workflowStart = Date.now()
  console.log('╔══════════════════════════════════════════════════════════╗')
  console.log('║          Tay Music DB — Daily Workflow                   ║')
  console.log('╚══════════════════════════════════════════════════════════╝')
  console.log(`Started: ${new Date().toISOString()}`)

  const results: StageResult[] = []

  // Stage 1: Ingest (critical — abort remaining if catastrophic failure)
  let ingestResult = runStage('Ingestion', 'ingest.ts')
  results.push(ingestResult)

  // Stage 2: Reconcile (critical — identifies completeness)
  let reconcileResult = runStage('Reconciliation', 'reconcile.ts', ['--mode=auto'])
  results.push(reconcileResult)

  // Stage 3: Enrich (non-critical — artwork/metadata can be retried)
  const enrichResult = runStage('Enrichment', 'enrich.ts', ['--max-jobs=200', '--minutes=90'])
  results.push(enrichResult)

  // ListenBrainz may be back by now: without this, an outage costs a whole day
  if (!ingestResult.success) {
    ingestResult = runStage('Ingestion, again', 'ingest.ts')
    results.push(ingestResult)
  }
  if (!reconcileResult.success) {
    reconcileResult = runStage('Reconciliation, again', 'reconcile.ts', ['--mode=auto'])
    results.push(reconcileResult)
  }

  // Track artists for imported Spotify history (non-critical; resumes where it stopped).
  // Last and with a time limit, so that it never holds up new plays and their details.
  results.push(runStage('History lookup', 'match-history.ts', ['--max=2500', '--minutes=45']))

  // ── Summary ───────────────────────────────────────────────────────────────
  const totalMs = Date.now() - workflowStart
  console.log('\n╔══════════════════════════════════════════════════════════╗')
  console.log('║                    Workflow Summary                      ║')
  console.log('╚══════════════════════════════════════════════════════════╝')

  for (const r of results) {
    const icon = r.success ? '✓' : '✗'
    const dur = (r.durationMs / 1000).toFixed(1)
    console.log(`  ${icon} ${r.stage.padEnd(20)} ${dur}s`)
    if (r.error) console.log(`    Error: ${r.error}`)
  }

  console.log(`\nTotal duration: ${(totalMs / 1000).toFixed(1)}s`)
  console.log(`Completed: ${new Date().toISOString()}`)

  // Critical = either ingest OR reconcile failed (data collection is affected)
  // Non-critical = only enrichment failed (metadata can be retried next run)
  const ingestFailed = !ingestResult.success
  const reconcileFailed = !reconcileResult.success
  const enrichFailed = !enrichResult.success
  const criticalFailure = ingestFailed || reconcileFailed

  if (criticalFailure) {
    const failed = [ingestFailed && 'Ingestion', reconcileFailed && 'Reconciliation'].filter(Boolean).join(' and ')
    console.error(`\n✗ CRITICAL: ${failed} failed — listening data may be incomplete`)
    console.error('  Enrichment was still attempted. Check logs above.')
    process.exit(1)
  }

  if (enrichFailed) {
    console.warn('\n⚠ Enrichment failed — listening data is complete, metadata jobs will retry next run')
    // Exit 0: ingest and reconcile succeeded; enrichment failures are self-healing via the jobs queue
    console.log('\n✓ Data collection stages completed successfully (enrichment needs retry)')
    return
  }

  console.log('\n✓ All stages completed successfully')
}

main().catch(err => {
  console.error('Orchestrator error:', err)
  process.exit(1)
})
