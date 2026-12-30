/**
 * Pictures for songs and artists known by name only, as the models hand them over.
 * What the site already has (chosen or checked by hand) goes first, then what Musical
 * Eras found, and only then a new search. Used by the jobs that prepare ready-made files.
 */
import { normName } from '@/analytics/site/attribution'
import { coverKey } from '@/analytics/site/eras/build'
import { META_FILE, readFile } from '@/analytics/site/eras/store'
import type { EraMeta } from '@/analytics/site/eras/types'
import { fetchAll } from '@/data/database/fetch-all'
import { findDeezerAlbum, findDeezerArtistByName, findDeezerSongCover, isDeezerPlaceholder } from './deezer'
import { getItunesAlbumArt } from './itunes'

export interface Pictured { entity_type: 'track' | 'artist' | 'album' | string; entity_id: string; name: string; artist_name: string; image_url?: string | null }
interface Album { name: string; rg: string | null; plays: number }

const songKey = (artist: string, title: string) => `${normName(artist)}|${normName(title)}`

/** Fill in `image_url`. `before`: the previous file's items, so a cover is searched for once. `search` false: only what is already stored. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function addPictures(db: any, items: Pictured[], before: Pictured[] = [], search = true): Promise<void> {
  const [meta, artists, records, listens] = await Promise.all([
    readFile<EraMeta>(db, META_FILE),
    fetchAll<{ artist_name: string; photo_url: string; image_broken: boolean | null }>(() => db.from('artists').select('artist_name, photo_url, image_broken').not('photo_url', 'is', null).order('artist_mbid')),
    fetchAll<{ release_group_mbid: string; artwork_url: string }>(() => db.from('albums').select('release_group_mbid, artwork_url').not('artwork_url', 'is', null).order('release_group_mbid')),
    fetchAll<{ track_name: string; artist_name: string; album_name: string; release_group_mbid: string | null }>(() => db.from('listens').select('track_name, artist_name, album_name, release_group_mbid').not('album_name', 'is', null).order('listened_at').order('id')),
  ])
  const photos = new Map(artists.filter(a => !a.image_broken && !isDeezerPlaceholder(a.photo_url)).map(a => [normName(a.artist_name), a.photo_url]))
  const own = new Map(records.map(r => [r.release_group_mbid, r.artwork_url]))
  const id = (x: Pictured) => `${x.entity_type}|${x.entity_id}`
  const known = new Map(before.filter(x => x.image_url).map(x => [id(x), x.image_url!]))
  const albums = new Map<string, Map<string, Album>>()
  for (const l of listens) {
    const k = songKey(l.artist_name, l.track_name), m = albums.get(k) ?? albums.set(k, new Map()).get(k)!
    const a = m.get(l.album_name) ?? m.set(l.album_name, { name: l.album_name, rg: null, plays: 0 }).get(l.album_name)!
    a.plays++
    a.rg ??= l.release_group_mbid
  }

  async function portrait(x: Pictured): Promise<string | null> {
    const k = normName(x.name)
    return photos.get(k) ?? meta?.artists[k]?.photo ?? known.get(id(x)) ?? (await findDeezerArtistByName(x.name))?.photoUrl ?? null
  }
  async function sleeve(x: Pictured): Promise<string | null> {
    const rg = listens.find(l => l.release_group_mbid && l.album_name === x.name && normName(l.artist_name) === normName(x.artist_name))?.release_group_mbid
    const stored = (rg && own.get(rg)) || meta?.covers[coverKey(x.artist_name, x.name)] || known.get(id(x))
    if (stored || !search) return stored || null
    return (await findDeezerAlbum(x.artist_name, x.name))?.cover || (await getItunesAlbumArt(x.artist_name, x.name))?.artworkUrl || null
  }
  /** The cover of the album the song is played from most; another of its albums when that one has none. */
  async function cover(x: Pictured): Promise<string | null> {
    const from = [...(albums.get(songKey(x.artist_name, x.name))?.values() ?? [])].sort((a, b) => b.plays - a.plays).slice(0, 3)
    for (const a of from) { const url = (a.rg && own.get(a.rg)) || meta?.covers[coverKey(x.artist_name, a.name)]; if (url) return url }
    if (known.has(id(x))) return known.get(id(x))!
    for (const a of from) {
      const url = (await findDeezerAlbum(x.artist_name, a.name))?.cover ?? (await getItunesAlbumArt(x.artist_name, a.name))?.artworkUrl
      if (url) return url
    }
    return findDeezerSongCover(x.artist_name, x.name)
  }

  const todo = [...new Map(items.map(x => [id(x), x]))], found = new Map<string, string | null>()
  let next = 0
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (next < todo.length) {
      const [k, x] = todo[next++]
      found.set(k, x.entity_type === 'artist' ? await portrait(x) : x.entity_type === 'album' ? await sleeve(x) : await cover(x))
    }
  }))
  // Deezer answers "nothing" when it is asked too fast, so artists without a picture are asked for once more, slowly
  for (const [k, x] of todo) {
    if (!search || x.entity_type !== 'artist' || found.get(k)) continue
    await new Promise(r => setTimeout(r, 200))
    found.set(k, await portrait(x))
  }
  for (const x of items) x.image_url = found.get(id(x)) ?? null
}
