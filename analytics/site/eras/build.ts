/**
 * Musical Eras: the whole archive as calendar quarters. Pure; the job in
 * data/jobs/eras.ts feeds it and stores the result.
 *
 * - A play counts from 30 seconds, as everywhere. Its time is Spotify's own
 *   (ms_played) for imported history, the estimate for the rest.
 * - A play's time is shared among its artists by the attribution weights, and
 *   each artist's part among their genres. Both add up to the play, so nothing is
 *   counted twice. What has no usable tag stays unclassified.
 * - Quarters are calendar days in the archive timezone.
 */
import { normName, type CreditRow } from '../attribution'
import { daysBetween, localDate } from '../calendar'
import { aggregateArtists } from '../rankings'
import { songTitle } from '../song-title'
import { searchTitle } from '@/data/musicbrainz/history-match'
import { quarterOf, quartersBetween, firstSteadyDay } from './quarters'
import { effectiveCount, jsd, shares, topShare, type Shares } from './stats'
import { describe, genreNote, titles, type Untitled } from './story'
import { FAMILIES, familyOf, genreWeights, UNCLASSIFIED, type GenreId, type GenreWeight } from './taxonomy'
import type { Change, Chapter, EraAlbum, EraArchive, EraArtist, EraGenre, EraMeta, EraSong, Mover, Newcomer } from './types'

export interface EraPlay {
  id: string
  listened_at: string
  track_name: string
  artist_name: string
  album_name: string | null
  release_group_mbid?: string | null
  /** Milliseconds played: measured by Spotify, or estimated. */
  ms: number
  measured: boolean
}

export const TOP = 25
/** Artists never named on the page, nor their songs and records; the next in line takes the place. Totals, genres and shift scores still count them. Same list as HIDE in obsession_analysis.py. */
const HIDE = new Set(['Taylor Swift'].map(normName))
const shown = (artist: string) => !HIDE.has(normName(artist))
/** Less listening than this is too little to compare. */
const COMPARABLE_MS = 5 * 3_600_000
const COMPARABLE_COVERAGE = 0.6

/** "Blonde (Deluxe)" and "Blonde" are one record; a bracket at the start is part of the name. */
export const albumTitle = (name: string) => name.replace(/(\S)\s*[([][^)\]]*(?:deluxe|remaster|edition|expanded|anniversary|version|bonus|mono|stereo|super)[^)\]]*[)\]]/gi, '$1').replace(/\s+-\s+(?:single|ep|(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?)$/i, '').trim() || name
export const coverKey = (artist: string, album: string) => `${normName(artist)}|${normName(albumTitle(album))}`

const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v)
/** The spelling most plays carry; ties go to the shorter one. */
const commonest = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1))[0][0]
/** The top entries by minutes and by plays, so either order can be shown. */
function both<T extends { ms: number; plays: number; key: string }>(rows: T[]): T[] {
  const by = (f: (r: T) => number, g: (r: T) => number) => [...rows].sort((a, b) => f(b) - f(a) || g(b) - g(a) || (a.key < b.key ? -1 : 1)).slice(0, TOP)
  const m = by(r => r.ms, r => r.plays)
  return [...m, ...by(r => r.plays, r => r.ms).filter(r => !m.includes(r))]
}
const round = <T extends { ms: number }>(r: T): T => ({ ...r, ms: Math.round(r.ms) })

interface Work { untitled: Untitled; artistMs: Map<string, number>; genreMs: Map<string, number>; names: Map<string, string>; plays: Map<string, number>; first: Map<string, string>; last: Map<string, string> }

export function buildEras(plays: EraPlay[], credits: CreditRow[], meta: EraMeta, timezone: string, now = new Date()): EraArchive {
  const today = localDate(now, timezone)
  const dayOf = new Map(plays.map(p => [p.id, localDate(p.listened_at, timezone)]))
  const from = firstSteadyDay([...dayOf.values()])
  if (!from) throw new Error('No plays to build eras from')
  const byListen = new Map<string, CreditRow[]>()
  for (const c of credits) if (c.role !== 'contributor') byListen.set(c.listen_id, [...(byListen.get(c.listen_id) ?? []), c])

  const genreCache = new Map<string, GenreWeight[]>()
  const genresOf = (name: string) => {
    const k = normName(name)
    let g = genreCache.get(k)
    if (!g) genreCache.set(k, g = genreWeights(meta.artists[k]?.tags ?? []))
    return g
  }

  const inQuarter = new Map<string, EraPlay[]>()
  for (const p of [...plays].sort((a, b) => (a.listened_at < b.listened_at ? -1 : 1))) {
    const day = dayOf.get(p.id)!
    if (day < from) continue
    const id = `${day.slice(0, 4)}-q${Math.ceil(Number(day.slice(5, 7)) / 3)}`
    inQuarter.set(id, [...(inQuarter.get(id) ?? []), p])
  }

  const ids = quartersBetween(from, today)
  const work = ids.map((id, i): Work => {
    const q = quarterOf(id)!, rows = inQuarter.get(id) ?? []
    const mine = rows.flatMap(p => byListen.get(p.id) ?? [])
    const msOf = new Map(rows.map(p => [p.id, p.ms]))
    const ms = rows.reduce((s, p) => s + p.ms, 0)
    const aggregates = aggregateArtists(mine, msOf)
    const artistMs = new Map(aggregates.map(a => [a.key, a.shareMs]))

    const lead = (p: EraPlay) => (byListen.get(p.id) ?? []).find(c => c.role === 'primary')
    interface Rec { ms: number; plays: number; titles: Map<string, number>; artists: Map<string, number>; albums: Map<string, number>; songs: Set<string> }
    const songs = new Map<string, Rec>(), albums = new Map<string, Rec>()
    const put = (m: Map<string, Rec>, key: string, p: EraPlay, title: string, song: string) => {
      const r = m.get(key) ?? { ms: 0, plays: 0, titles: new Map(), artists: new Map(), albums: new Map(), songs: new Set<string>() }
      r.ms += p.ms; r.plays++; r.songs.add(song)
      add(r.titles, title, 1); add(r.artists, lead(p)?.artist_name ?? p.artist_name, 1)
      if (p.album_name) add(r.albums, p.album_name, 1)
      m.set(key, r)
    }
    for (const p of rows) {
      const a = lead(p)?.artist_key ?? normName(p.artist_name), song = `${a}|${songTitle(searchTitle(p.track_name))}`
      put(songs, song, p, searchTitle(p.track_name), song)
      if (p.album_name) put(albums, `${a}|${normName(albumTitle(p.album_name))}`, p, albumTitle(p.album_name), song)
    }
    const cover = (artist: string, album: string | null) => (album ? meta.covers[coverKey(artist, album)] ?? null : null)

    const genreMs = new Map<string, number>(), subMs = new Map<string, Map<string, number>>(), carriers = new Map<string, Map<string, number>>()
    const names = new Map(aggregates.map(a => [a.key, a.name]))
    for (const [key, time] of artistMs) {
      const g = genresOf(names.get(key)!)
      if (g.length === 0) add(genreMs, UNCLASSIFIED, time)
      for (const { family, sub, weight } of g) {
        add(genreMs, family, time * weight)
        add(subMs.get(family) ?? subMs.set(family, new Map()).get(family)!, sub, time * weight)
        add(carriers.get(family) ?? carriers.set(family, new Map()).get(family)!, names.get(key)!, time * weight)
      }
    }
    const topKeys = (m: Map<string, number> | undefined, n: number) => [...(m ?? [])].sort((a, b) => b[1] - a[1]).slice(0, n)
    const genres: EraGenre[] = [...FAMILIES.map(f => f.id), UNCLASSIFIED].map((g): EraGenre => ({
      id: g as GenreId, ms: Math.round(genreMs.get(g) ?? 0), share: ms ? (genreMs.get(g) ?? 0) / ms : 0,
      subs: topKeys(subMs.get(g), 6).map(([name, x]) => ({ name, share: ms ? x / ms : 0 })),
      artists: topKeys(carriers.get(g), 3 + HIDE.size).map(([name]) => name).filter(shown).slice(0, 3),
    })).sort((a, b) => Number(a.id === UNCLASSIFIED) - Number(b.id === UNCLASSIFIED) || b.ms - a.ms)

    const albumRows = [...albums].map(([key, r]): EraAlbum => { const artist = commonest(r.artists), title = commonest(r.titles); return { key, title, artist, plays: r.plays, ms: r.ms, tracks: r.songs.size, cover: cover(artist, title) } }).filter(a => shown(a.artist))
    const first = new Map<string, string>(), last = new Map<string, string>()
    for (const p of rows) for (const c of byListen.get(p.id) ?? []) {
      if (!first.has(c.artist_key)) first.set(c.artist_key, dayOf.get(p.id)!)
      last.set(c.artist_key, dayOf.get(p.id)!)
    }
    return {
      artistMs, genreMs, names, first, last, plays: new Map(aggregates.map(a => [a.key, a.listens])),
      untitled: {
        id, number: i + 1, year: q.year, quarter: q.quarter, start: q.start, end: q.end,
        from: i === 0 ? from : q.start, to: q.end < today ? q.end : today,
        status: rows.length === 0 ? 'empty' : q.end >= today ? 'current' : i === 0 && from > q.start ? 'partial' : 'complete',
        ms: Math.round(ms), plays: rows.length, measured: ms ? rows.reduce((s, p) => s + (p.measured ? p.ms : 0), 0) / ms : 0,
        artistCount: aggregates.filter(a => a.primaryListens > 0).length, songCount: songs.size, albumCount: albums.size,
        artists: both(aggregates.map((a): EraArtist => ({ key: a.key, name: a.name, plays: a.listens, ms: a.shareMs, share: ms ? a.shareMs / ms : 0, photo: meta.artists[normName(a.name)]?.photo ?? null })).filter(a => shown(a.name))).map(round),
        songs: both([...songs].map(([key, r]): EraSong => { const artist = commonest(r.artists), album = r.albums.size ? commonest(r.albums) : null; return { key, title: commonest(r.titles), artist, album: album && albumTitle(album), plays: r.plays, ms: r.ms, cover: cover(artist, album) } }).filter(x => shown(x.artist))).map(round),
        albums: both(albumRows).map(round),
        definingAlbum: albumRows.filter(a => a.tracks >= 4).sort((a, b) => b.ms - a.ms).map(round)[0] ?? null,
        genres,
      },
    }
  })

  const changes = compare(work)
  const named = titles(work.map(w => w.untitled))
  const chapters = work.map((w, i): Chapter => ({
    ...w.untitled, title: named[i].title, titleBasis: named[i].basis,
    description: describe(w.untitled, work[i - 1]?.untitled ?? null), genreNote: genreNote(w.untitled, changes[i]), change: changes[i],
  }))
  const ms = chapters.reduce((s, c) => s + c.ms, 0), part = (f: (c: Chapter) => number) => (ms ? chapters.reduce((s, c) => s + c.ms * f(c), 0) / ms : 0)
  return {
    version: 1, generatedAt: now.toISOString(), timezone, from, to: today, ms, plays: chapters.reduce((s, c) => s + c.plays, 0),
    measured: part(c => c.measured), classified: part(c => 1 - (c.genres.find(g => g.id === UNCLASSIFIED)?.share ?? 0)),
    families: FAMILIES.map(f => f.id), chapters,
  }
}

function compare(work: Work[]): Array<Change | null> {
  const classified = (w: Work): Shares => shares(new Map([...w.genreMs].filter(([k]) => k !== UNCLASSIFIED)))
  const coverage = (w: Work) => 1 - (w.genreMs.get(UNCLASSIFIED) ?? 0) / Math.max(1, w.untitled.ms)
  const seen = new Map<string, string>() // artist → last day heard before the quarter in hand
  const out = work.map((w, i): Change | null => {
    const prev = work[i - 1]
    const now = shares(w.artistMs)
    let change: Change | null = null
    if (prev && w.untitled.plays > 0 && prev.untitled.plays > 0) {
      const then = shares(prev.artistMs)
      const enough = w.untitled.ms >= COMPARABLE_MS && prev.untitled.ms >= COMPARABLE_MS
      const g = classified(w), h = classified(prev)
      const move = (k: string): Mover => ({ name: w.names.get(k) ?? prev.names.get(k)!, before: then.get(k) ?? 0, after: now.get(k) ?? 0 })
      const moves = [...new Set([...now.keys(), ...then.keys()])].map(k => ({ k, ...move(k) })).filter(m => shown(m.name))
      const strip = ({ name, before, after }: Mover): Mover => ({ name, before, after })
      const arrivals = [...w.first].map(([k, day]) => ({ k, name: w.names.get(k)!, plays: w.plays.get(k) ?? 0, ms: Math.round(w.artistMs.get(k) ?? 0), share: now.get(k) ?? 0, away: seen.has(k) ? daysBetween(seen.get(k)!, day) : null }))
        .sort((a, b) => b.ms - a.ms)
      const fresh = arrivals.filter(a => a.away == null)
      change = {
        previousId: prev.untitled.id,
        artistShift: enough ? Math.round(jsd(now, then) * 100) : null,
        genreShift: enough && coverage(w) >= COMPARABLE_COVERAGE && coverage(prev) >= COMPARABLE_COVERAGE ? Math.round(jsd(g, h) * 1000) / 10 : null,
        rank: null, ranked: 0,
        genres: FAMILIES.map(f => ({ id: f.id, points: ((g.get(f.id) ?? 0) - (h.get(f.id) ?? 0)) * 100 })).sort((a, b) => Math.abs(b.points) - Math.abs(a.points)),
        rising: moves.filter(m => m.after - m.before >= 0.005).sort((a, b) => (b.after - b.before) - (a.after - a.before)).slice(0, 5).map(strip),
        falling: moves.filter(m => m.before >= 0.01 && m.after <= m.before / 3).sort((a, b) => (a.after - a.before) - (b.after - b.before)).slice(0, 5).map(strip),
        firstTime: fresh.filter(a => shown(a.name)).slice(0, 5).map(({ name, plays, ms, share }): Newcomer => ({ name, plays, ms, share })),
        returning: arrivals.filter(a => a.away != null && a.away >= 90 && a.plays >= 3 && shown(a.name)).slice(0, 5).map(({ name, plays, ms, share, away }) => ({ name, plays, ms, share, away: away! })),
        newShare: fresh.reduce((s, a) => s + a.share, 0), newArtists: fresh.length,
        variety: { before: effectiveCount(then), after: effectiveCount(now) }, topTen: { before: topShare(then, 10), after: topShare(now, 10) },
      }
    }
    for (const [k, d] of w.last) seen.set(k, d)
    return change
  })
  const ranked = out.filter(c => c?.artistShift != null).sort((a, b) => b!.artistShift! - a!.artistShift!)
  ranked.forEach((c, i) => { c!.rank = i + 1; c!.ranked = ranked.length })
  return out
}

/** What still needs looking up: artists without tags, and pictures for everything shown. */
export function missing(archive: EraArchive, meta: EraMeta) {
  const photos = new Set<string>(), covers = new Map<string, { artist: string; album: string }>()
  for (const c of archive.chapters) {
    for (const a of c.artists) if (meta.artists[normName(a.name)]?.photo === undefined) photos.add(a.name)
    for (const x of [...c.albums.map(a => ({ artist: a.artist, album: a.title })), ...c.songs.flatMap(s => (s.album ? [{ artist: s.artist, album: s.album }] : []))]) {
      if (!(coverKey(x.artist, x.album) in meta.covers)) covers.set(coverKey(x.artist, x.album), x)
    }
  }
  return { photos: [...photos], covers: [...covers] }
}
export const mapsToSound = (tags: Array<{ name: string }>) => tags.some(t => familyOf(t.name))
