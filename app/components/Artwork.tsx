'use client'

import Image from 'next/image'
import { useEffect, useState, type CSSProperties } from 'react'
import { deezerLoader, isDeezerImage, isOptimizableImageUrl, normalizeImageUrl } from '@/data/artwork/hosts'

/**
 * Every artist photo, album cover and track thumbnail renders through here.
 *
 * Load ladder — a broken-image icon is never shown:
 *   1. Next image optimizer (when the host is allowlisted in data/artwork/hosts.ts),
 *      or for Deezer the nearest size Deezer has
 *   2. The original source URL, unoptimized (covers optimizer 4xx/quota errors
 *      and hosts we have not allowlisted yet)
 *   3. Editorial placeholder: artist monogram, or record glyph for releases
 */

type Kind = 'artist' | 'album'

interface Props {
  src: string | null | undefined
  alt: string
  kind: Kind
  /** Fixed square size in px. Omit to fill the (position: relative) parent. */
  size?: number
  sizes?: string
  objectPosition?: CSSProperties['objectPosition']
  priority?: boolean
  /** Skip the image optimizer: the source already serves a small enough file. */
  direct?: boolean
}

export function Artwork({ src, alt, kind, size, sizes, objectPosition = 'center', priority, direct }: Props) {
  // Drawings made on the spot (the yearly design preview) need no host
  const url = src?.startsWith('data:image/') ? src : normalizeImageUrl(src)
  const [stage, setStage] = useState<0 | 1 | 2>(0)

  useEffect(() => { setStage(0) }, [url])

  const optimizable = url && !direct ? isOptimizableImageUrl(url) : false
  // Skip stage 0 when the optimizer would reject the host anyway.
  const effective = !url ? 2 : stage === 0 && !optimizable ? 1 : stage

  if (effective === 2) return <ArtworkFallback kind={kind} name={alt} size={size} />

  const common = {
    src: url!,
    alt,
    unoptimized: effective === 1,
    loader: effective === 0 && isDeezerImage(url!) ? deezerLoader : undefined,
    priority,
    onError: () => setStage(effective === 0 ? 1 : 2),
    style: { objectFit: 'cover' as const, objectPosition, display: 'block' },
  }

  return size
    ? <Image key={`${url}-${effective}`} {...common} width={size} height={size} />
    : <Image key={`${url}-${effective}`} {...common} fill sizes={sizes ?? '100vw'} />
}

export function ArtworkFallback({ kind, name, size }: { kind: Kind; name: string; size?: number }) {
  const box: CSSProperties = size
    ? { width: size, height: size }
    : { position: 'absolute', inset: 0 }
  const glyph = size ?? 160

  return (
    <div
      role="img"
      aria-label={name}
      style={{
        ...box,
        background: '#E8E5DF',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {kind === 'artist' ? (
        <span style={{
          fontFamily: 'var(--serif)',
          fontSize: size ? size * 0.42 : 'clamp(28px, 6vw, 56px)',
          color: '#B0ADA6',
          lineHeight: 1,
        }}>
          {name.trim()[0]?.toUpperCase() ?? '·'}
        </span>
      ) : (
        <svg width={size ? size * 0.35 : '28%'} height={size ? size * 0.35 : '28%'} viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="9" stroke="#B0ADA6" strokeWidth={glyph < 60 ? 1.5 : 1} />
          <circle cx="12" cy="12" r="3" stroke="#B0ADA6" strokeWidth={glyph < 60 ? 1.5 : 1} />
        </svg>
      )}
    </div>
  )
}
