#!/usr/bin/env node
/**
 * Look up the track artists of a local Spotify export, for fit_attribution.py.
 *
 * Reads and writes only data/my_spotify_data/ (ignored by git); the database is
 * not touched, so the weights can be fitted without importing the history.
 * MusicBrainz sees track, album-artist names only, 1 request a second.
 * Safe to stop and start again: tracks already looked up are kept.
 *
 * Usage: npx tsx --tsconfig tsconfig.workers.json data/jobs/history-credits.ts [--from=2026-01-01] [--to=2026-11-15] [--first="Artist,Artist"] [--max=5000]
 */
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { searchRecordings } from '@/data/musicbrainz/client'
import { pickRecording, searchQuery } from '@/data/musicbrainz/history-match'
import { historyKey, isHistoryFile, slimRecord } from '@/data/spotify/history'
import type { SpotifyHistoryRecord } from '@/data/spotify/types'

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace('--', '').split('=')))
const FROM = args.from ?? '2026-01-01', TO = args.to ?? '2026-11-15'
const FIRST = new Set((args.first ?? '').split(',').filter(Boolean))
const MAX = parseInt(args.max ?? '5000')
const MIN_MS = 30_000
const AUDIO = 'data/my_spotify_data/raw/audio'
const OUT = 'data/my_spotify_data/derived/credits.json'

/** Track URI → its credits in MusicBrainz, or null when it was looked up and not found. */
type Credits = Record<string, { recording: string; credits: Array<{ mbid: string; name: string; join: string }> } | null>

async function main() {
  const plays = new Map<string, ReturnType<typeof slimRecord> & object>()
  for (const f of readdirSync(AUDIO).filter(isHistoryFile)) {
    for (const r of JSON.parse(readFileSync(join(AUDIO, f), 'utf8')) as SpotifyHistoryRecord[]) {
      const s = slimRecord(r)
      if (s?.uri && s.ms > MIN_MS && s.ts.slice(0, 10) >= FROM && s.ts.slice(0, 10) <= TO) plays.set(historyKey(s), s)
    }
  }
  const tracks = new Map<string, { uri: string; title: string; artist: string; album: string | null; n: number }>()
  for (const s of plays.values()) {
    const t = tracks.get(s.uri!) ?? { uri: s.uri!, title: s.track, artist: s.artist, album: s.album, n: 0 }
    t.n++
    tracks.set(t.uri, t)
  }

  const done: Credits = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}
  const save = () => { writeFileSync(`${OUT}.tmp`, JSON.stringify(done), { mode: 0o600 }); renameSync(`${OUT}.tmp`, OUT) }
  const queue = [...tracks.values()].filter(t => !(t.uri in done))
    .sort((a, b) => Number(FIRST.has(b.artist)) - Number(FIRST.has(a.artist)) || b.n - a.n || (a.uri < b.uri ? -1 : 1)).slice(0, MAX)
  console.log(`${plays.size} plays of ${tracks.size} tracks; ${queue.length} to look up`)

  let looked = 0, inARow = 0
  for (const t of queue) {
    const found = await searchRecordings(searchQuery(t))
    if (found === null) { // no answer: leave it for the next run
      if (++inARow >= 10) { console.error('MusicBrainz is not answering; stopping'); break }
      continue
    }
    inARow = 0
    const m = pickRecording(t, found)
    done[t.uri] = m && { recording: m.recordingMbid, credits: m.credits.map(c => ({ mbid: c.artist.id, name: c.name, join: c.joinphrase ?? '' })) }
    if (++looked % 25 === 0) save()
    if (looked % 100 === 0) console.log(`  ${looked} looked up, ${Object.values(done).filter(Boolean).length} found`)
  }
  save()
  const covered = [...tracks.values()].filter(t => done[t.uri]).reduce((n, t) => n + t.n, 0)
  console.log(`Done: credits for ${(covered / plays.size * 100).toFixed(1)}% of plays`)
}

main().catch(err => { console.error(err); process.exit(1) })
