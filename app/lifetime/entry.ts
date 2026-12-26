import type { LifetimeEdition } from '@/analytics/site/lifetime/types'

/** What the register says of an edition. */
export type Entry = Pick<LifetimeEdition, 'year' | 'status' | 'publishedAt' | 'timezone' | 'plays'> & { first: string }
export const entryOf = ({ year, status, publishedAt, timezone, plays, artists }: LifetimeEdition): Entry => ({ year, status, publishedAt, timezone, plays, first: artists[0].name })
