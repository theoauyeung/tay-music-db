/**
 * Which album (MusicBrainz release group) a play belongs to.
 *
 * ListenBrainz maps a play to *a* release of its recording, often a
 * compilation or another edition ("Running Red Lights" on a Rough Trade shop
 * compilation, "Blue Monday" on Power, Corruption & Lies). When the play came
 * from Spotify we know the album it was really played from, and MusicBrainz
 * often links that Spotify album to its release. In order:
 *
 *   1. a manual override (album_overrides), by Spotify album or by artist and album name
 *   2. the release group MusicBrainz links the Spotify album to (spotify_album_links)
 *   3. ListenBrainz's own mapping
 *
 * Used at ingest and by the daily album pass in the enrich job, so a re-fetched
 * play gets the same answer and a correction is never undone.
 */
import { normName } from '@/analytics/site/attribution'

export interface AlbumOverride {
  spotify_album_id: string | null
  artist_name: string | null
  album_name: string | null
  release_group_mbid: string
}

/** What MusicBrainz says about a Spotify album. A null group: no link yet. */
export interface SpotifyAlbumLink {
  spotify_album_id: string
  release_group_mbid: string | null
  release_mbid: string | null
}

export interface AlbumPlay {
  artist_name: string
  album_name: string | null
  spotify_album_id: string | null
  release_group_mbid: string | null
}

export type AlbumChoice = {
  release_group_mbid: string | null
  /** Set when the Spotify album's own release is known. */
  release_mbid_specific: string | null
  chosen_by: 'override' | 'spotify' | 'listenbrainz'
}

/** Album titles compared loosely: case, accents, punctuation and spacing ignored. */
export function albumTitleKey(title: string | null | undefined): string {
  return (title ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

const overrideKey = (artist: string, album: string) => `${normName(artist)}|${albumTitleKey(album)}`

export class AlbumRules {
  private bySpotify = new Map<string, string>()
  private byName = new Map<string, string>()
  private links = new Map<string, SpotifyAlbumLink>()

  constructor(overrides: AlbumOverride[], links: SpotifyAlbumLink[]) {
    for (const o of overrides) {
      if (o.spotify_album_id) this.bySpotify.set(o.spotify_album_id, o.release_group_mbid)
      else if (o.artist_name && o.album_name) this.byName.set(overrideKey(o.artist_name, o.album_name), o.release_group_mbid)
    }
    for (const l of links) this.links.set(l.spotify_album_id, l)
  }

  choose(play: AlbumPlay): AlbumChoice {
    const override = (play.spotify_album_id && this.bySpotify.get(play.spotify_album_id))
      || (play.album_name && this.byName.get(overrideKey(play.artist_name, play.album_name)))
    if (override) return { release_group_mbid: override, release_mbid_specific: null, chosen_by: 'override' }
    const link = play.spotify_album_id ? this.links.get(play.spotify_album_id) : undefined
    if (link?.release_group_mbid) {
      return { release_group_mbid: link.release_group_mbid, release_mbid_specific: link.release_mbid, chosen_by: 'spotify' }
    }
    return { release_group_mbid: play.release_group_mbid, release_mbid_specific: null, chosen_by: 'listenbrainz' }
  }
}

/** Edition words that do not make two titles different albums. */
const WORDS = String.raw`\b(?:deluxe|remaster(?:ed)?|edition|anniversary|expanded|bonus|instrumentals?|version|remix(?:es)?)\b`
const EDITION = new RegExp(String.raw`\s*(?:[([][^()[\]]*${WORDS}[^()[\]]*[)\]]|[-+–]\s+[^-+–]*${WORDS}.*)\s*$`, 'i')

/**
 * Whether the album a play is filed under looks wrong for the album it was
 * played from: a different title (edition words aside), or a compilation the
 * play's own album is not. For the admin page; nothing is changed automatically.
 */
export function looksMisfiled(playedFrom: string | null, filedUnder: string | null, secondaryTypes: string[] | null): boolean {
  if (!playedFrom || !filedUnder) return false
  const a = albumTitleKey(playedFrom.replace(EDITION, '')), b = albumTitleKey(filedUnder.replace(EDITION, ''))
  if (a === b) return false
  if (a.startsWith(b) || b.startsWith(a)) return (secondaryTypes ?? []).includes('Compilation')
  return true
}

/** A release group id from a bare id or a MusicBrainz release-group URL; null otherwise. */
export function parseReleaseGroupRef(input: string): { kind: 'release-group' | 'release'; id: string } | null {
  const m = input.trim().match(/(?:musicbrainz\.org\/(release-group|release)\/)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)
  if (!m) return null
  return { kind: (m[1] as 'release' | 'release-group' | undefined) ?? 'release-group', id: m[2].toLowerCase() }
}
