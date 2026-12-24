#!/usr/bin/env node
/**
 * Find the track artists of imported Spotify history.
 *
 * Spotify's export names only the album artist, so guests are invisible. This
 * looks each track up in MusicBrainz (free to store, 1 request a second),
 * most-played tracks first, and records the credits. Tracks the archive already
 * knows from ListenBrainz need no lookup. Runs daily in a workflow of its own
 * (.github/workflows/history.yml) until nothing is left, and stops after
 * --minutes: a busy MusicBrainz can take 15 seconds a track.
 *
 * Usage: npx tsx --tsconfig tsconfig.workers.json data/jobs/match-history.ts [--max=2500] [--minutes=45] [--dry-run]
 */
import { normName } from '@/analytics/site/attribution'
import { loadAttribution } from '@/analytics/site/attribution-data'
import { fetchAll } from '@/data/database/fetch-all'
import { songTitle } from '@/analytics/site/song-title'
import { pickRecording, searchQuery, type HistoryMatch } from '@/data/musicbrainz/history-match'
import { searchRecordings } from '@/data/musicbrainz/client'
import { createServerClient } from '@/data/database/server'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const MAX = parseInt(args.max ?? '2500')
const DEADLINE = Date.now() + parseFloat(args.minutes ?? '45') * 60_000
const DRY = 'dry-run' in args
/** Artists and albums played less than this are not worth a photo or cover lookup. */
const ARTWORK_MIN_PLAYS = 10

interface Row { id: string; track_name: string; artist_name: string; album_name: string | null }
interface Group { title: string; artist: string; album: string | null; ids: string[] }

async function main() {
  const db = createServerClient()
  // attribution_confidence is empty until a track has been looked at
  const rows = await fetchAll<Row>(() => db.from('listens').select('id, track_name, artist_name, album_name')
    .eq('source', 'spotify_history').is('attribution_confidence', null).order('id'))
  if (rows.length === 0) { console.log('No Spotify history waiting for a lookup'); return }

  const groups = new Map<string, Group>()
  for (const r of rows) {
    const key = [r.artist_name, r.track_name, r.album_name ?? ''].join('\u0000')
    const g = groups.get(key) ?? { title: r.track_name, artist: r.artist_name, album: r.album_name, ids: [] }
    g.ids.push(r.id)
    groups.set(key, g)
  }
  const { catalogue } = await loadAttribution(db)
  const known = (g: Group) => {
    const key = `${normName(g.title)}|${normName(g.artist)}`
    return catalogue.recordingByTitle.has(key) || catalogue.spotifyByTitle.has(key)
  }

  const queue = [...groups.values()].sort((a, b) => b.ids.length - a.ids.length || (a.title < b.title ? -1 : 1))
  console.log(`${rows.length} plays of ${queue.length} tracks waiting`)

  const mark = async (ids: string[], values: Record<string, unknown>) => {
    if (DRY) return
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await db.from('listens').update(values).in('id', ids.slice(i, i + 100))
      if (error) throw new Error(error.message)
    }
  }
  const must = async (q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q
    if (error) throw new Error(error.message)
  }

  const save = async (g: Group, m: HistoryMatch) => {
    if (DRY) return
    await must(db.from('artists').upsert(m.credits.map(c => ({ artist_mbid: c.artist.id, artist_name: c.artist.name })),
      { onConflict: 'artist_mbid', ignoreDuplicates: true }))
    await must(db.from('artist_credits').upsert(m.credits.map((c, i) => ({
      entity_type: 'recording', entity_mbid: m.recordingMbid, artist_mbid: c.artist.id,
      credited_name: c.name, join_phrase: c.joinphrase ?? '', position: i + 1,
    })), { onConflict: 'entity_type,entity_mbid,artist_mbid,position', ignoreDuplicates: true }))
    await mark(g.ids, {
      recording_mbid: m.recordingMbid, artist_mbid: m.credits[0].artist.id, release_group_mbid: m.releaseGroupMbid,
      attribution_confidence: 'inferred',
    })
    if (g.ids.length >= ARTWORK_MIN_PLAYS) {
      // Behind everything the daily listens need (lower runs first)
      const jobs = [{ entity_type: 'artist', entity_id: m.credits[0].artist.id, priority: 60 }]
      if (m.releaseGroupMbid) jobs.push({ entity_type: 'album', entity_id: m.releaseGroupMbid, priority: 70 })
      await must(db.from('enrichment_jobs').upsert(jobs, { onConflict: 'entity_type,entity_id', ignoreDuplicates: true }))
    }
  }

  let skipped = 0, looked = 0, matched = 0, failed = 0, inARow = 0, guests = 0
  for (const g of queue) {
    if (known(g)) { await mark(g.ids, { attribution_confidence: 'inferred' }); skipped++; continue }
    if (looked >= MAX || Date.now() >= DEADLINE) continue
    looked++
    const found = await searchRecordings(searchQuery(g))
    if (found === null) { // the service did not answer: leave the track for the next run
      failed++
      if (++inARow >= 10) { console.error('MusicBrainz is not answering; stopping until the next run'); break }
      continue
    }
    inARow = 0
    const m = pickRecording(g, found)
    if (m) { await save(g, m); matched++; if (m.credits.length > 1) guests++ }
    else await mark(g.ids, { attribution_confidence: 'unresolved' })
    if (looked % 100 === 0) console.log(`  ${looked} looked up, ${matched} matched`)
  }
  console.log(`${skipped} already known, ${looked} looked up, ${matched} matched (${guests} with several artists), ${failed} unanswered, ${Math.max(0, queue.length - skipped - looked)} left`)
}

main().catch(err => { console.error(err); process.exit(1) })
