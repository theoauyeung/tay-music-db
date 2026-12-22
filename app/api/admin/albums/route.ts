import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/data/database/server'
import { fetchAll, fetchIn } from '@/data/database/fetch-all'
import { looksMisfiled, parseReleaseGroupRef } from '@/data/musicbrainz/album-choice'
import { loadAlbumPlays, loadAlbumRules, refileStoredPlays } from '@/data/musicbrainz/file-albums'
import { fetchRelease } from '@/data/musicbrainz/client'

/**
 * Albums to check: plays filed under an album that does not look like the one
 * they were played from (a compilation, another edition, a live recording
 * mapped to the studio album), and the albums set by hand.
 */

function denied(req: NextRequest): NextResponse | null {
  const secret = process.env.ADMIN_SECRET
  if (!secret) return NextResponse.json({ error: 'ADMIN_SECRET not configured' }, { status: 503 })
  if (req.headers.get('x-admin-secret') !== secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return null
}

/** An exact, case-insensitive ilike pattern. */
const exactly = (s: string) => s.replace(/[\\%_]/g, '\\$&')

interface Override { id: number; spotify_album_id: string | null; artist_name: string | null; album_name: string | null; release_group_mbid: string }

export async function GET(req: NextRequest) {
  const no = denied(req); if (no) return no
  const db = createServerClient()
  const [plays, rules, overrides] = await Promise.all([
    loadAlbumPlays(db),
    loadAlbumRules(db),
    fetchAll<Override>(() => db.from('album_overrides').select('id, spotify_album_id, artist_name, album_name, release_group_mbid').order('id')).catch(() => []),
  ])
  const albums = new Map((await fetchIn<{ release_group_mbid: string; mb_title: string | null; secondary_types: string[] | null }>(
    plays.map(p => p.release_group_mbid).filter((x): x is string => !!x),
    chunk => db.from('albums').select('release_group_mbid, mb_title, secondary_types').in('release_group_mbid', chunk).order('release_group_mbid'),
  )).map(a => [a.release_group_mbid, a]))

  const groups = new Map<string, {
    spotifyAlbumId: string | null; artistName: string; playedFrom: string; plays: number
    releaseGroupMbid: string | null; filedUnder: string | null; compilation: boolean; chosenBy: string; overrideId: number | null
  }>()
  for (const p of plays) {
    if (!p.album_name) continue
    const key = p.spotify_album_id ?? `${p.artist_name}|${p.album_name}`.toLowerCase()
    const g = groups.get(key)
    if (g) { g.plays++; continue }
    const album = p.release_group_mbid ? albums.get(p.release_group_mbid) : undefined
    const override = overrides.find(o => o.spotify_album_id
      ? o.spotify_album_id === p.spotify_album_id
      : o.artist_name?.toLowerCase() === p.artist_name.toLowerCase() && o.album_name?.toLowerCase() === p.album_name!.toLowerCase())
    groups.set(key, {
      spotifyAlbumId: p.spotify_album_id, artistName: p.artist_name, playedFrom: p.album_name, plays: 1,
      releaseGroupMbid: p.release_group_mbid, filedUnder: album?.mb_title ?? null,
      compilation: (album?.secondary_types ?? []).includes('Compilation'),
      chosenBy: rules.choose(p).chosen_by, overrideId: override?.id ?? null,
    })
  }
  const toCheck = [...groups.values()]
    // A play filed by its Spotify album's MusicBrainz link is on the album it was played
    // from, even when that album is a compilation (Substance 1987): nothing to check.
    .filter(g => g.overrideId != null || (g.chosenBy !== 'spotify' && looksMisfiled(g.playedFrom, g.filedUnder, g.compilation ? ['Compilation'] : [])))
    .sort((a, b) => Number(b.overrideId == null) - Number(a.overrideId == null) || b.plays - a.plays)
  return NextResponse.json({ albums: toCheck })
}

/** Set the album for a Spotify album, or for an artist and album name. */
export async function POST(req: NextRequest) {
  const no = denied(req); if (no) return no
  const { spotifyAlbumId, artistName, albumName, releaseGroup, note } = await req.json()
  const ref = typeof releaseGroup === 'string' ? parseReleaseGroupRef(releaseGroup) : null
  if (!ref) return NextResponse.json({ error: 'Give a MusicBrainz release-group or release link, or its ID' }, { status: 400 })
  if (!spotifyAlbumId && !(artistName && albumName)) return NextResponse.json({ error: 'spotifyAlbumId, or artistName and albumName, required' }, { status: 400 })

  let rg = ref.id
  if (ref.kind === 'release') {
    const release = await fetchRelease(ref.id).catch(() => null)
    if (!release?.['release-group']?.id) return NextResponse.json({ error: 'MusicBrainz did not return that release; try again or use its release group' }, { status: 502 })
    rg = release['release-group'].id
  }

  const db = createServerClient()
  const match = spotifyAlbumId
    ? db.from('album_overrides').delete().eq('spotify_album_id', spotifyAlbumId)
    : db.from('album_overrides').delete().is('spotify_album_id', null).ilike('artist_name', exactly(artistName)).ilike('album_name', exactly(albumName))
  const { error: clearError } = await match
  if (clearError) return NextResponse.json({ error: clearError.message }, { status: 500 })
  const { error } = await db.from('album_overrides').insert({
    spotify_album_id: spotifyAlbumId ?? null,
    artist_name: spotifyAlbumId ? null : artistName,
    album_name: spotifyAlbumId ? null : albumName,
    release_group_mbid: rg,
    note: note ?? null,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, releaseGroupMbid: rg, moved: await refileStoredPlays(db) })
}

/** Remove a hand-set album: its plays go back to the Spotify link or ListenBrainz's mapping. */
export async function DELETE(req: NextRequest) {
  const no = denied(req); if (no) return no
  const { id } = await req.json()
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const db = createServerClient()
  const { error } = await db.from('album_overrides').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, moved: await refileStoredPlays(db) })
}
