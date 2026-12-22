'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Artwork } from '@/app/components/Artwork'
import { Masthead } from '@/app/components/Masthead'
import { ListeningCalendar } from '@/app/components/ListeningCalendar'
import type { StatsResponse } from '@/analytics/site/types'
import {
  AlbumGrid, ArtistRows, artistFigure, artistSecond, BODY, fmt, INK, IVORY, label, leadNote, ListeningHabits, Methodology, MetricToggle,
  minutes, MUTED, PLACEHOLDER, plural, RULE, RunnersUp, section, SectionHead, SERIF, TrackList, type Metric,
} from '@/app/components/editorial'
import { TRACKING_START } from '@/analytics/site/periods'
import { isHistoryFile, toBatches } from '@/data/spotify/history'
import type { ImportBatchResult, SpotifyHistoryRecord } from '@/data/spotify/types'

// The approved editorial design ("The Monthly Edit" mockup, 2026-12-17).
// Palette, type and spacing follow that mockup; see DESIGN.md.

type PeriodType = 'monthly' | 'weekly' // the yearly page is app/yearly

const TRACKING_ORIGIN_MONTH = { y: 2026, m: 11 }            // December 2026 = issue 001
const TRACKING_ORIGIN_WEEK = TRACKING_START.getTime()           // Monday, Pacific midnight
const DAY_MS = 86_400_000
const TRACKING_STARTED = TRACKING_START.getTime()

// ─── Formatting ────────────────────────────────────────────────────────────────

function periodLabel(stats: StatsResponse, period: PeriodType) {
  const { start, end } = stats.period
  const tz = stats.timezone
  if (period === 'monthly') return fmt(start, tz, { month: 'long', year: 'numeric' })
  const sameMonth = fmt(start, tz, { month: 'short' }) === fmt(end, tz, { month: 'short' })
  const from = fmt(start, tz, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })
  return `${from} – ${fmt(end, tz, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

function issueLabel(stats: StatsResponse, period: PeriodType) {
  const tz = stats.timezone
  if (period === 'weekly') {
    const n = Math.max(1, Math.round((Date.parse(stats.period.start) - TRACKING_ORIGIN_WEEK) / (7 * DAY_MS)) + 1)
    return `THE WEEKLY EDIT · ${String(n).padStart(3, '0')}`
  }
  const y = Number(fmt(stats.period.start, tz, { year: 'numeric' }))
  const m = Number(fmt(stats.period.start, tz, { month: 'numeric' })) - 1
  const n = Math.max(1, (y - TRACKING_ORIGIN_MONTH.y) * 12 + (m - TRACKING_ORIGIN_MONTH.m) + 1)
  return `THE MONTHLY EDIT · ${String(n).padStart(3, '0')}`
}

function kicker(stats: StatsResponse, period: PeriodType) {
  const tz = stats.timezone
  const parts = [period === 'weekly' ? `WEEK OF ${fmt(stats.period.start, tz, { day: 'numeric', month: 'long', year: 'numeric' })}` : periodLabel(stats, period)]
  parts.push(stats.period.isPartial ? 'IN PROGRESS' : 'COMPLETE')
  const tracked = stats.period.trackingStartDate
  if (tracked && Date.parse(tracked) > Date.parse(stats.period.start)) {
    parts.push(`TRACKED SINCE ${fmt(tracked, 'UTC', { day: 'numeric', month: 'short' })}`)
  }
  return parts.join(' · ').toUpperCase()
}

// ─── Rotation and sync status (independent of the period) ─────────────────────

interface RotationState {
  available: boolean
  daysRemaining?: number
  data?: unknown[]
}

function useSideData() {
  const [rotation, setRotation] = useState<{ new: RotationState | null; back: RotationState | null }>({ new: null, back: null })
  const [lastSync, setLastSync] = useState<string | null>(null)
  useEffect(() => {
    const get = (u: string) => fetch(u).then(r => (r.ok ? r.json() : null)).catch(() => null)
    Promise.all([get('/api/rotation/new'), get('/api/rotation/back')]).then(([n, b]) => setRotation({ new: n, back: b }))
    get('/api/sync/status').then(s => {
      const done = (s?.logs ?? []).find((l: { status: string; completed_at: string | null }) => l.status === 'completed' && l.completed_at)
      setLastSync(done?.completed_at ?? null)
    })
  }, [])
  return { rotation, lastSync }
}

function RotationBlock({ title, state, days, blurb }: { title: string; state: RotationState | null; days: number; blurb: string }) {
  let body: string
  if (!state) body = ''
  else if (!state.available) {
    const opens = new Date(Date.now() + (state.daysRemaining ?? days) * DAY_MS)
    body = `${blurb} Unlocks around ${opens.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}${title.startsWith('New') ? ', or sooner with a Spotify history upload' : ''}.`
  } else {
    const n = state.data?.length ?? 0
    body = n ? `${plural(n, 'entry', 'entries')} in rotation this week.` : 'Nothing has entered rotation this week.'
  }
  return (
    <div style={{ flex: '1 1 380px' }}>
      <h2 style={{ fontFamily: SERIF, fontSize: 26, fontWeight: 400 }}>{title}</h2>
      <p style={{ marginTop: 8, fontSize: 13, lineHeight: 1.5, color: MUTED }}>{body}</p>
    </div>
  )
}

// ─── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const params = useParams()
  const router = useRouter()
  const period = (params.period as PeriodType) ?? 'monthly'
  const validPeriod = (['monthly', 'weekly'] as PeriodType[]).includes(period)

  const [stats, setStats] = useState<StatsResponse | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [statsLoading, setStatsLoading] = useState(true)
  const [offset, setOffset] = useState(0)
  const [artistMetric, setArtistMetric] = useState<Metric>('plays')
  const [trackMetric, setTrackMetric] = useState<Metric>('plays')
  const [albumMetric, setAlbumMetric] = useState<Metric>('plays')

  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [spotifyFiles, setSpotifyFiles] = useState<FileList | null>(null)
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  // The action waiting for the admin password, if one was refused without it
  const [locked, setLocked] = useState<'sync' | 'import' | null>(null)
  const [password, setPassword] = useState('')
  const { rotation, lastSync } = useSideData()

  const fetchStats = useCallback(async (p: PeriodType, off: number) => {
    setStatsLoading(true)
    setStatsError(null)
    try {
      const res = await fetch(`/api/stats/${p}?offset=${off}`)
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        setStatsError(body.error ?? 'Failed to load')
        return
      }
      setStats(await res.json())
    } catch {
      setStatsError('Network error')
    } finally {
      setStatsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!validPeriod) { router.replace('/monthly'); return }
    // ?offset=-1 is the previous period (the Listening Calendar links use it)
    const fromUrl = Math.min(0, parseInt(new URLSearchParams(window.location.search).get('offset') ?? '0') || 0)
    setOffset(fromUrl)
    fetchStats(period, fromUrl)
  }, [period, validPeriod, fetchStats, router])

  if (!validPeriod) return null

  // dir -1 = previous period, +1 = next; offsets are 0 (current) or negative
  const navigate = (dir: -1 | 1) => {
    const next = Math.min(0, offset + dir)
    setOffset(next)
    window.history.replaceState(null, '', next ? `/${period}?offset=${next}` : `/${period}`)
    fetchStats(period, next)
  }

  /** POST with the remembered admin password; a refusal opens the password field. */
  const adminPost = async (url: string, action: 'sync' | 'import', body?: string): Promise<Response | null> => {
    const res = await fetch(url, { method: 'POST', body, headers: { 'x-admin-secret': localStorage.getItem(ADMIN_KEY) ?? '' } })
    if (res.status !== 401) { setLocked(null); return res }
    setSyncMsg(localStorage.getItem(ADMIN_KEY) ? 'That password was not accepted' : null)
    localStorage.removeItem(ADMIN_KEY)
    setLocked(action)
    return null
  }

  const unlock = () => {
    if (!password || !locked) return
    localStorage.setItem(ADMIN_KEY, password)
    setPassword('')
    if (locked === 'sync') triggerSync()
    else importSpotify()
  }

  const triggerSync = async () => {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const res = await adminPost('/api/sync/run', 'sync')
      if (!res) return
      const data = await res.json()
      setSyncMsg(res.ok ? `Synced — ${data.imported ?? 0} new listens` : (data.error ?? 'Sync failed'))
      if (res.ok) fetchStats(period, offset)
    } catch {
      setSyncMsg('Network error')
    } finally {
      setSyncing(false)
    }
  }

  // The files are read here and sent in small batches; see data/spotify/history.ts.
  const importSpotify = async () => {
    if (!spotifyFiles?.length) return
    setImporting(true)
    setSyncMsg(null)
    try {
      const files = Array.from(spotifyFiles).filter(f => isHistoryFile(f.name))
      if (files.length === 0) { setSyncMsg('Choose the Streaming_History_Audio_….json files from Spotify’s export'); return }
      const records: SpotifyHistoryRecord[] = []
      for (const f of files) {
        const part = JSON.parse(await f.text())
        for (const rec of part) records.push(rec)
      }
      const { batches, total } = toBatches(records)
      const send = async (body: unknown) => {
        const res = await adminPost('/api/sync/spotify-import', 'import', JSON.stringify(body))
        if (!res) return null // password needed; the files stay chosen for the retry
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error ?? `Import failed (${res.status})`)
        return data
      }
      let added = 0, matched = 0, sent = 0
      for (const streams of batches) {
        const r: ImportBatchResult | null = await send({ streams })
        if (!r) return
        added += r.added; matched += r.matched; sent += r.received
        setSyncMsg(`Importing… ${Math.round(sent / total * 100)}%`)
      }
      if (!(await send({ finish: true, added }))) return
      setSyncMsg(`Added ${plural(added, 'play')}; ${matched.toLocaleString()} were already here`)
      setSpotifyFiles(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      fetchStats(period, offset)
    } catch (err) {
      setSyncMsg(`${err instanceof Error ? err.message : 'Import failed'} It is safe to run it again.`)
    } finally {
      setImporting(false)
    }
  }

  const ready = !statsLoading && stats && !statsError
  // The archive began on 14 Dec 2026; nothing before the first tracked period
  const atEarliest = !!stats && Date.parse(stats.period.start) - TRACKING_STARTED < DAY_MS
  const unit = period === 'weekly' ? 'WEEK' : 'MONTH'

  return (
    <div style={{ background: IVORY, color: INK, minHeight: '100vh' }}>
      <div className="ed-wrap">

        {/* ── Masthead ───────────────────────────────────────────────────── */}
        <Masthead current={period} issue={stats && !statsError ? issueLabel(stats, period) : '\u00a0'}>
          {stats && !statsError && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button type="button" aria-label={`Previous ${unit.toLowerCase()}`} disabled={atEarliest || statsLoading} onClick={() => navigate(-1)}
                style={{ ...arrow, color: atEarliest ? '#B8B5AC' : INK, cursor: atEarliest ? 'default' : 'pointer' }}>‹</button>
              <span style={{ fontFamily: SERIF, fontSize: 16, minWidth: 120, textAlign: 'center' }}>{periodLabel(stats, period)}</span>
              <button type="button" aria-label={`Next ${unit.toLowerCase()}`} disabled={offset >= 0 || statsLoading} onClick={() => navigate(1)}
                style={{ ...arrow, color: offset >= 0 ? '#B8B5AC' : INK, cursor: offset >= 0 ? 'default' : 'pointer' }}>›</button>
            </div>
          )}
        </Masthead>

        {statsError && (
          <p style={{ color: '#A1301F', fontSize: 13, padding: '32px 0' }}>{statsError}</p>
        )}
        {statsLoading && <p style={{ color: MUTED, fontSize: 13, padding: '32px 0' }}>Loading…</p>}

        {ready && stats.overview.totalListens === 0 && (
          <>
            <p style={{ fontFamily: SERIF, fontSize: 28, padding: '48px 0 40px', borderBottom: `1px solid ${RULE}` }}>Nothing has been played this {unit.toLowerCase()} yet.</p>
            {stats.calendar && <ListeningCalendar calendar={stats.calendar} />}
          </>
        )}

        {ready && stats.overview.totalListens > 0 && (() => {
          const o = stats.overview
          const artists = stats.rankings.artists[artistMetric]
          const lead = artists[0]
          const runners = artists.slice(1, 3)
          const rest = artists.slice(3, 10)
          const tracks = stats.rankings.tracks[trackMetric].slice(0, 6)
          const albums = stats.rankings.albums[albumMetric].slice(0, 6)
          const byPlays = artistMetric === 'plays'
          return (
            <>
              {/* ── Opening spread ─────────────────────────────────────── */}
              <section style={{ display: 'flex', flexWrap: 'wrap', gap: '32px 56px', alignItems: 'flex-end', padding: '36px 0 32px', borderBottom: `1px solid ${RULE}` }}>
                <div style={{ flex: '1 1 380px' }}>
                  <div style={{ ...label, letterSpacing: '0.14em' }}>{kicker(stats, period)}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 16, marginTop: 10, flexWrap: 'wrap' }}>
                    <div className="ed-hero" style={{ fontFamily: SERIF, fontSize: 128, lineHeight: 0.9, fontWeight: 400, letterSpacing: '-0.03em' }}>
                      {minutes(o.estimatedMinutes)}
                    </div>
                    <div>
                      <div style={{ fontFamily: SERIF, fontSize: 26, fontStyle: 'italic', lineHeight: 1.1 }}>minutes listened</div>
                      <div style={{ fontSize: 13, color: MUTED, marginTop: 6 }}>
                        {o.estimatedHours != null ? `≈ ${o.estimatedHours} hours · ` : ''}estimated listening time
                        {(o.uncertainMinutes ?? 0) > 0 ? ` · up to ${o.uncertainMinutes.toLocaleString()} min after breaks may not have played` : ''}
                      </div>
                    </div>
                  </div>
                </div>
                <dl className="ed-stats" style={{ flex: '1 1 460px', display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', borderLeft: `1px solid ${RULE}` }}>
                  {[
                    ['PLAYS', o.totalListens],
                    ['ARTISTS', o.uniqueArtists],
                    ['TRACKS', o.uniqueTracks],
                    ['ALBUMS', o.uniqueAlbums],
                    ['MIN / DAY', o.avgDailyMinutes != null ? Math.round(o.avgDailyMinutes) : null],
                  ].map(([k, v], i) => (
                    <div key={k as string} style={{ padding: '0 14px', borderRight: i < 4 ? `1px solid ${RULE}` : 'none' }}>
                      <dt style={{ fontSize: 10, letterSpacing: '0.12em', color: MUTED }}>{k}</dt>
                      <dd style={{ marginTop: 6, fontFamily: SERIF, fontSize: 30 }}>{v == null ? '—' : (v as number).toLocaleString()}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              {/* ── The Artists ────────────────────────────────────────── */}
              {lead && (
                <section style={section}>
                  <div style={{ marginBottom: 18 }}>
                    <SectionHead title="The Artists">
                      <MetricToggle label="Rank artists by" value={artistMetric} onChange={setArtistMetric} />
                    </SectionHead>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '28px 36px' }}>
                    <figure style={{ flex: '1.4 1 480px', minWidth: 0 }}>
                      <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 10', maxHeight: 420, overflow: 'hidden', background: PLACEHOLDER }}>
                        <Artwork key={lead.name} src={lead.photoUrl} alt={lead.name} kind="artist" priority
                          sizes="(max-width: 768px) 100vw, 680px" objectPosition="center 30%" />
                      </div>
                    </figure>
                    <div style={{ flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                      <div style={{ ...label, letterSpacing: '0.14em' }}>NO. 1 ARTIST OF THE {unit}</div>
                      <div className="ed-lead" style={{ fontFamily: SERIF, fontSize: 48, lineHeight: 1.02, marginTop: 10, letterSpacing: '-0.01em' }}>{lead.name}</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 22px', marginTop: 16, alignItems: 'baseline' }}>
                        <div>
                          <span style={{ fontFamily: SERIF, fontSize: 34 }}>{artistFigure(lead, artistMetric)}</span>{' '}
                          <span style={{ fontSize: 13, color: MUTED }}>{byPlays ? (lead.listens === 1 ? 'play' : 'plays') : 'minutes'}</span>
                        </div>
                        <div style={{ fontSize: 13, color: MUTED }}>{artistSecond(lead, artistMetric)} · {lead.sharePercent}% of listening time</div>
                      </div>
                      <p style={{ marginTop: 12, fontSize: 14, lineHeight: 1.5, color: BODY }}>{leadNote(lead, stats)}</p>
                      {runners.length > 0 && (
                        <RunnersUp artists={runners} metric={artistMetric} />
                      )}
                    </div>
                  </div>
                  {rest.length > 0 && (
                    <ArtistRows artists={rest} metric={artistMetric} />
                  )}
                </section>
              )}

              {/* ── On Repeat + The Records ────────────────────────────── */}
              <section style={{ ...section, display: 'flex', flexWrap: 'wrap', gap: '32px 48px' }}>
                <div style={{ flex: '1 1 440px', minWidth: 0 }}>
                  <SectionHead title="On Repeat">
                    <MetricToggle label="Rank tracks by" value={trackMetric} onChange={setTrackMetric} />
                  </SectionHead>
                  <TrackList tracks={tracks} />
                </div>
                <div style={{ flex: '1 1 440px', minWidth: 0 }}>
                  <SectionHead title="The Records">
                    <MetricToggle label="Rank albums by" value={albumMetric} onChange={setAlbumMetric} />
                  </SectionHead>
                  <AlbumGrid albums={albums} metric={albumMetric} />
                </div>
              </section>

              {/* ── The Listening Calendar ──────────────────────────────── */}
              {stats.calendar && <ListeningCalendar calendar={stats.calendar} />}

              {/* ── Listening Habits ───────────────────────────────────── */}
              <ListeningHabits stats={stats} />
            </>
          )
        })()}

        {/* ── Rotation ───────────────────────────────────────────────────── */}
        {ready && (
          <section style={{ display: 'flex', flexWrap: 'wrap', gap: '24px 48px', padding: '28px 0 30px', borderBottom: `1px solid ${RULE}` }}>
            <RotationBlock title="New in Rotation" state={rotation.new} days={45} blurb="Needs 45 days of history to tell a new favourite from a passing play." />
            <RotationBlock title="Back in Rotation" state={rotation.back} days={60} blurb="Needs 60 days of history to spot a return." />
          </section>
        )}

        {/* ── Methodology ────────────────────────────────────────────────── */}
        {ready && stats.overview.totalListens > 0 && (
          <Methodology overview={stats.overview} />
        )}

        {/* ── Footer ─────────────────────────────────────────────────────── */}
        <footer style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, paddingTop: 16, fontSize: 12, color: MUTED }}>
          <span>
            Tay Music DB · synced daily from ListenBrainz
            {lastSync && ` · last sync ${new Date(lastSync).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`}
          </span>
          <span>Metadata: MusicBrainz · Artwork: Cover Art Archive, Deezer, iTunes</span>
        </footer>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', marginTop: 14, fontSize: 12 }}>
          <button type="button" onClick={triggerSync} disabled={syncing} style={utilBtn}>{syncing ? 'Syncing…' : 'Sync now'}</button>
          <label style={{ ...utilBtn, display: 'inline-flex', alignItems: 'center' }}>
            Import Spotify history
            <input ref={fileInputRef} type="file" accept=".json" multiple style={{ display: 'none' }}
              onChange={e => setSpotifyFiles(e.target.files)} />
          </label>
          {spotifyFiles && spotifyFiles.length > 0 && (
            <button type="button" onClick={importSpotify} disabled={importing} style={utilBtn}>
              {importing ? 'Importing…' : `Upload ${plural(spotifyFiles.length, 'file')}`}
            </button>
          )}
          {locked && (
            <form onSubmit={e => { e.preventDefault(); unlock() }} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoFocus
                autoComplete="current-password" aria-label="Admin password" placeholder="Admin password"
                style={{ border: 'none', borderBottom: `1px solid ${INK}`, background: 'none', color: INK, font: 'inherit', padding: '6px 0', width: 150 }} />
              <button type="submit" disabled={!password || syncing || importing} style={utilBtn}>Unlock</button>
            </form>
          )}
          {syncMsg && <span role="status" style={{ color: MUTED }}>{syncMsg}</span>}
        </div>
      </div>
    </div>
  )
}

/** Where this browser remembers the admin password. */
const ADMIN_KEY = 'tay-admin'

const arrow: CSSProperties = { width: 44, height: 44, border: 'none', background: 'none', fontSize: 18 }

const utilBtn: CSSProperties = {
  background: 'none', border: 'none', padding: '12px 0', fontSize: 12, color: MUTED,
  textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer',
}
