import type { GenreId } from '@/analytics/site/eras/taxonomy'

/**
 * One colour per genre family, everywhere on the page. Neighbours in the stack
 * were checked for colour-blind separation on ivory; names always go with them.
 */
export const GENRE_COLORS: Record<GenreId, string> = {
  rock: '#99482F', indie: '#BF8F35', folk: '#55752A', pop: '#BC79A6', soul: '#195C8D', hiphop: '#C9793F', jazz: '#70498F', electronic: '#139482', unclassified: '#CFCBC0',
}
