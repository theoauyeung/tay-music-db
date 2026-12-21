'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import { displayAlbumName } from '@/analytics/site/display'

interface Artist {
  artist_mbid: string
  artist_name: string
  photo_url: string | null
  photo_source: string | null
  photo_attribution: string | null
}

interface Album {
  release_group_mbid: string
  mb_title: string
  spotify_release_name: string | null
  display_name_override: string | null
  artist_mbid: string | null
  artwork_url: string | null
  artwork_source: string | null
}

interface ArtworkData {
  artists: Artist[]
  albums: Album[]
}

function ImageCell({ url, label }: { url: string | null; label: string }) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading')

  useEffect(() => {
    if (!url) { setStatus('error'); return }
    setStatus('loading')
  }, [url])

  if (!url) return <div style={{ width: 80, height: 80, background: '#1a1a1a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: '#555', borderRadius: 4 }}>no image</div>

  return (
    <div style={{ position: 'relative', width: 80, height: 80 }}>
      <img
        src={url}
        alt={label}
        width={80}
        height={80}
        style={{ objectFit: 'cover', borderRadius: 4, display: status === 'error' ? 'none' : 'block' }}
        onLoad={() => setStatus('ok')}
        onError={() => setStatus('error')}
      />
      {status === 'loading' && <div style={{ position: 'absolute', inset: 0, background: '#1a1a1a', borderRadius: 4 }} />}
      {status === 'error' && (
        <div style={{ width: 80, height: 80, background: '#2a0000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#ff4444', borderRadius: 4, textAlign: 'center', padding: 4 }}>
          URL broken
        </div>
      )}
      {status === 'ok' && (
        <div style={{ position: 'absolute', bottom: 2, right: 2, background: '#00aa44', borderRadius: 2, width: 8, height: 8 }} title="loads OK" />
      )}
    </div>
  )
}

function OverrideForm({ entityType, entityId, name, onSave }: { entityType: string; entityId: string; name: string; onSave: () => void }) {
  const [url, setUrl] = useState('')
  const [attribution, setAttribution] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!url.trim()) return
    setSaving(true)
    const secret = prompt('Admin secret:')
    if (!secret) { setSaving(false); return }
    await fetch('/api/admin/artwork', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-secret': secret },
      body: JSON.stringify({ entityType, entityId, imageUrl: url.trim(), attribution }),
    })
    setSaving(false)
    setUrl('')
    onSave()
  }

  return (
    <div style={{ marginTop: 8, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <input
        value={url}
        onChange={e => setUrl(e.target.value)}
        placeholder="Override image URL"
        style={{ flex: 1, minWidth: 200, background: '#111', border: '1px solid #333', color: '#fff', padding: '4px 8px', borderRadius: 4, fontSize: 12 }}
      />
      <input
        value={attribution}
        onChange={e => setAttribution(e.target.value)}
        placeholder="Attribution (optional)"
        style={{ width: 160, background: '#111', border: '1px solid #333', color: '#fff', padding: '4px 8px', borderRadius: 4, fontSize: 12 }}
      />
      <button onClick={save} disabled={saving || !url.trim()} style={{ background: '#1db954', color: '#000', border: 'none', padding: '4px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
        {saving ? 'Saving…' : 'Set'}
      </button>
    </div>
  )
}

interface AlbumToCheck {
  spotifyAlbumId: string | null
  artistName: string
  playedFrom: string
  plays: number
  releaseGroupMbid: string | null
  filedUnder: string | null
  compilation: boolean
  chosenBy: 'override' | 'spotify' | 'listenbrainz'
  overrideId: number | null
}

const CHOSEN_BY = { override: 'set by hand', spotify: 'Spotify album link', listenbrainz: 'ListenBrainz mapping' }

/** Plays filed under an album that does not look like the one they were played from. */
function AlbumsToCheck({ secret }: { secret: string }) {
  const [albums, setAlbums] = useState<AlbumToCheck[] | null>(null)
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')

  async function load() {
    const res = await fetch('/api/admin/albums', { headers: { 'x-admin-secret': secret } })
    setAlbums(res.ok ? (await res.json()).albums : [])
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function send(method: 'POST' | 'DELETE', body: object) {
    setMessage('Saving…')
    const res = await fetch('/api/admin/albums', {
      method, headers: { 'Content-Type': 'application/json', 'x-admin-secret': secret }, body: JSON.stringify(body),
    })
    const out = await res.json().catch(() => ({}))
    setMessage(res.ok ? `Saved. ${out.moved ?? 0} plays refiled; artwork and names update on the next enrichment run.` : `Not saved: ${out.error ?? res.status}`)
    if (res.ok) load()
  }

  if (!albums) return <p style={{ color: '#777', fontSize: 13, marginBottom: 40 }}>Loading albums to check…</p>
  return (
    <section style={{ marginBottom: 40 }}>
      <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6, color: '#aaa' }}>Albums to check ({albums.length})</h2>
      <p style={{ fontSize: 12, color: '#777', marginBottom: 12, maxWidth: 720 }}>
        Plays filed under an album whose title does not match the one they were played from, or under a compilation.
        Some are fine (a single filed under its album). To correct one, paste the right album&apos;s MusicBrainz
        release-group or release link.
      </p>
      {message && <p style={{ fontSize: 12, color: '#1db954', marginBottom: 12 }}>{message}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {albums.map(a => {
          const key = a.spotifyAlbumId ?? `${a.artistName}|${a.playedFrom}`
          return (
            <div key={key} style={{ background: '#111', borderRadius: 6, padding: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{a.playedFrom} <span style={{ color: '#777', fontWeight: 400 }}>· {a.artistName} · {a.plays} {a.plays === 1 ? 'play' : 'plays'}</span></div>
              <div style={{ fontSize: 12, color: '#aaa', marginTop: 2 }}>
                Filed under <strong style={{ color: a.overrideId ? '#1db954' : '#ff9b6b' }}>{a.filedUnder ?? 'no album'}</strong>
                {a.compilation && ' (compilation)'} · {CHOSEN_BY[a.chosenBy]}
                {!a.spotifyAlbumId && ' · no Spotify album: matched by artist and album name'}
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  id={`album-ref-${key}`}
                  value={refs[key] ?? ''}
                  onChange={e => setRefs({ ...refs, [key]: e.target.value })}
                  placeholder="musicbrainz.org/release-group/…"
                  style={{ flex: 1, minWidth: 220, background: '#0a0a0a', border: '1px solid #333', color: '#fff', padding: '4px 8px', borderRadius: 4, fontSize: 12 }}
                />
                <button
                  disabled={!refs[key]?.trim()}
                  onClick={() => send('POST', a.spotifyAlbumId
                    ? { spotifyAlbumId: a.spotifyAlbumId, releaseGroup: refs[key] }
                    : { artistName: a.artistName, albumName: a.playedFrom, releaseGroup: refs[key] })}
                  style={{ background: '#1db954', color: '#000', border: 'none', padding: '4px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                >Set album</button>
                {a.overrideId != null && (
                  <button onClick={() => send('DELETE', { id: a.overrideId })} style={{ background: '#1a1a1a', color: '#aaa', border: '1px solid #333', padding: '4px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
                    Undo
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default function ArtworkReviewPage() {
  const [data, setData] = useState<ArtworkData | null>(null)
  const [secret, setSecret] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'all' | 'missing' | 'has_art'>('all')

  async function load(s: string) {
    setLoading(true)
    setError('')
    const res = await fetch(`/api/admin/artwork`, { headers: { 'x-admin-secret': s } })
    if (!res.ok) { setError('Invalid secret or server error'); setLoading(false); return }
    setData(await res.json())
    setLoading(false)
  }

  if (!data) {
    return (
      <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16 }}>
        <h1 style={{ fontSize: 20, fontWeight: 600 }}>Artwork Review</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="password"
            placeholder="Admin secret"
            value={secret}
            onChange={e => setSecret(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && load(secret)}
            style={{ background: '#111', border: '1px solid #333', color: '#fff', padding: '8px 12px', borderRadius: 6, width: 240 }}
          />
          <button onClick={() => load(secret)} disabled={loading} style={{ background: '#1db954', color: '#000', border: 'none', padding: '8px 16px', borderRadius: 6, cursor: 'pointer', fontWeight: 600 }}>
            {loading ? 'Loading…' : 'Load'}
          </button>
        </div>
        {error && <p style={{ color: '#ff4444', fontSize: 13 }}>{error}</p>}
      </div>
    )
  }

  const filteredArtists = data.artists.filter(a =>
    filter === 'all' ? true : filter === 'missing' ? !a.photo_url : !!a.photo_url
  )
  const filteredAlbums = data.albums.filter(a =>
    filter === 'all' ? true : filter === 'missing' ? !a.artwork_url : !!a.artwork_url
  )

  const artistsWithPhoto = data.artists.filter(a => a.photo_url).length
  const albumsWithArt = data.albums.filter(a => a.artwork_url).length

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#fff', padding: 32, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 1100, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Artwork Review</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            {(['all', 'missing', 'has_art'] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)} style={{ background: filter === f ? '#1db954' : '#1a1a1a', color: filter === f ? '#000' : '#aaa', border: '1px solid #333', padding: '4px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
                {f === 'all' ? 'All' : f === 'missing' ? 'Missing' : 'Has art'}
              </button>
            ))}
            <button onClick={() => load(secret)} style={{ background: '#1a1a1a', color: '#aaa', border: '1px solid #333', padding: '4px 12px', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>
              Refresh
            </button>
          </div>
        </div>

        {/* Summary */}
        <div style={{ display: 'flex', gap: 16, marginBottom: 32, flexWrap: 'wrap' }}>
          {[
            { label: 'Artists with photo', value: `${artistsWithPhoto} / ${data.artists.length}`, ok: artistsWithPhoto === data.artists.length },
            { label: 'Albums with artwork', value: `${albumsWithArt} / ${data.albums.length}`, ok: albumsWithArt === data.albums.length },
            { label: 'Missing artist photos', value: String(data.artists.length - artistsWithPhoto), ok: data.artists.length - artistsWithPhoto === 0 },
            { label: 'Missing album art', value: String(data.albums.length - albumsWithArt), ok: data.albums.length - albumsWithArt === 0 },
          ].map(s => (
            <div key={s.label} style={{ background: '#111', border: `1px solid ${s.ok ? '#1a3a1a' : '#3a1a1a'}`, borderRadius: 8, padding: '12px 20px', minWidth: 160 }}>
              <div style={{ fontSize: 11, color: '#777', marginBottom: 4 }}>{s.label}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: s.ok ? '#1db954' : '#ff6b6b' }}>{s.value}</div>
            </div>
          ))}
        </div>

        <AlbumsToCheck secret={secret} />

        {/* Artists */}
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16, color: '#aaa' }}>Artists ({filteredArtists.length})</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 1, marginBottom: 40 }}>
          {filteredArtists.map(artist => (
            <div key={artist.artist_mbid} style={{ background: '#111', borderRadius: 6, padding: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <ImageCell url={artist.photo_url} label={artist.artist_name} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 2 }}>{artist.artist_name}</div>
                <div style={{ fontSize: 11, color: '#666', marginBottom: 2 }}>mbid: {artist.artist_mbid}</div>
                {artist.photo_url ? (
                  <>
                    <div style={{ fontSize: 11, color: '#1db954' }}>source: {artist.photo_source}</div>
                    {artist.photo_attribution && <div style={{ fontSize: 10, color: '#555', marginTop: 2 }}>{artist.photo_attribution}</div>}
                    <div style={{ fontSize: 10, color: '#444', marginTop: 2, wordBreak: 'break-all' }}>{artist.photo_url.substring(0, 80)}</div>
                  </>
                ) : (
                  <div style={{ fontSize: 11, color: '#ff6b6b' }}>No photo — not found in TheAudioDB or Wikidata</div>
                )}
                <OverrideForm entityType="artist" entityId={artist.artist_mbid} name={artist.artist_name} onSave={() => load(secret)} />
              </div>
            </div>
          ))}
        </div>

        {/* Albums */}
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16, color: '#aaa' }}>Albums ({filteredAlbums.length})</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 8 }}>
          {filteredAlbums.map(album => (
            <div key={album.release_group_mbid} style={{ background: '#111', borderRadius: 6, padding: 12, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <ImageCell url={album.artwork_url} label={displayAlbumName(album)} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{displayAlbumName(album)}</div>
                {album.artwork_url ? (
                  <div style={{ fontSize: 11, color: '#1db954' }}>{album.artwork_source}</div>
                ) : (
                  <div style={{ fontSize: 11, color: '#ff6b6b' }}>No artwork</div>
                )}
                <OverrideForm entityType="album" entityId={album.release_group_mbid} name={displayAlbumName(album)} onSave={() => load(secret)} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
