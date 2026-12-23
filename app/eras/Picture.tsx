import type { ComponentProps } from 'react'
import { Artwork } from '@/app/components/Artwork'

/** Deezer and Apple make any size themselves, which spares the site's image quota. Null: another host. */
export function sized(url: string | null | undefined, px: number): string | null {
  if (!url) return null
  if (/dzcdn\.net\/.*\/\d+x\d+-/.test(url)) return url.replace(/\/\d+x\d+-/, `/${px}x${px}-`)
  if (/mzstatic\.com\/.*\/\d+x\d+bb\./.test(url)) return url.replace(/\/\d+x\d+bb\./, `/${px}x${px}bb.`)
  return null
}

/** `px`: 250, 500 or 1000. Deezer keeps these ready; it takes a second to make any other size. */
export function Picture({ src, px, ...rest }: Omit<ComponentProps<typeof Artwork>, 'direct'> & { px: 250 | 500 | 1000 }) {
  const small = sized(src, px)
  return <Artwork {...rest} src={small ?? src} direct={small != null} />
}
