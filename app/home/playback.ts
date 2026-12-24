/**
 * The order of events for the records on the homepage.
 *
 *   enter  the sleeve arrives, the record inside it
 *   open   the record slides out and turns; the title appears
 *   close  the record goes back in, then the next sleeve enters as this one leaves
 */
export type Phase = 'enter' | 'open' | 'close'

export interface Playback {
  /** The album on show, as its place in the order of this visit. */
  at: number
  /** The album on its way out, while the next one enters. */
  leaving: number | null
  phase: Phase
  /** Which album follows once this one has closed. */
  next: number
  /** -1 when going back, so the sleeves travel the other way. */
  direction: 1 | -1
}

/** Milliseconds in each phase: about three seconds an album. The transitions in home.module.css are timed to fit. */
export const DURATION: Record<Phase, number> = { enter: 600, open: 1950, close: 500 }

export const wrap = (i: number, count: number) => ((i % count) + count) % count

/**
 * A random order of the records, by index, in which no artist follows themselves, also not
 * where the loop starts again. Every such order is equally likely. Falls back to the order of
 * the list if none turns up.
 */
export function shuffle(artists: string[], random: () => number = Math.random): number[] {
  const order = artists.map((_, i) => i)
  for (let tries = 0; tries < 1000; tries++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]]
    }
    if (order.every((r, i) => artists[r] !== artists[order[wrap(i + 1, order.length)]])) return order
  }
  return artists.map((_, i) => i)
}

export const start = (count: number, at = 0): Playback =>
  ({ at, leaving: null, phase: 'enter', next: wrap(at + 1, count), direction: 1 })

const swap = (p: Playback, to: number, count: number): Playback =>
  ({ at: to, leaving: p.at, phase: 'enter', next: wrap(to + 1, count), direction: p.direction })

/** The phase after this one. */
export function advance(p: Playback, count: number): Playback {
  if (p.phase === 'enter') return { ...p, leaving: null, phase: 'open', direction: 1 }
  if (p.phase === 'open') return { ...p, phase: 'close' }
  return swap(p, p.next, count)
}

/** Previous (-1) or next (1). An open record goes back into its sleeve first; more presses move further. */
export function skip(p: Playback, by: 1 | -1, count: number): Playback {
  if (p.phase === 'open') return { ...p, phase: 'close', next: wrap(p.at + by, count), direction: by }
  if (p.phase === 'close') return { ...p, next: wrap(p.next + by, count), direction: by }
  return swap({ ...p, direction: by }, wrap(p.at + by, count), count)
}
