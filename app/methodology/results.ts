import type { ResearchResults } from '@/app/research/Results'
import type { NoteId } from './notes'

/** Published evaluations by research note. A note without one says that its results are forthcoming. */
export const RESULTS: Partial<Record<NoteId, ResearchResults>> = {}
