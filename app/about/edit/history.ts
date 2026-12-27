/** The list being edited, with every step before and after it. Nothing here is saved or sent. */
import { MOST, sameRecording, type Draft, type Song } from '@/data/hundred/collection'

export interface History {
  past: Draft[][]
  list: Draft[]
  future: Draft[][]
  /** The note being typed: its letters are one step together, not one each. */
  typing: string | null
}
export type Change =
  | { do: 'add'; songs: Song[]; ids: string[] }
  | { do: 'remove'; id: string }
  | { do: 'move'; id: string; to: number }
  | { do: 'note'; id: string; note: string }
  | { do: 'year'; id: string; year: number | null }
  | { do: 'replace'; id: string; song: Song }
  | { do: 'load'; list: Draft[] }
  | { do: 'undo' } | { do: 'redo' } | { do: 'pause' }

export const begin = (list: Draft[]): History => ({ past: [], list, future: [], typing: null })
const STEPS = 200

/** Put a song at a rank, counted from 1; a rank outside the list means its nearest end. */
export function moved(list: Draft[], id: string, to: number): Draft[] {
  const from = list.findIndex(e => e.id === id), at = Math.min(Math.max(Math.round(to), 1), list.length) - 1
  if (from < 0 || !Number.isFinite(at) || at === from) return list
  const out = list.filter(e => e.id !== id)
  out.splice(at, 0, list[from])
  return out
}

/** What can be added: no recording twice, a hundred at most. */
export function addable(list: Draft[], songs: Song[]): { take: Song[]; twice: Song[]; over: Song[] } {
  const take: Song[] = [], twice: Song[] = [], over: Song[] = []
  for (const s of songs) {
    if (list.some(e => sameRecording(e, s)) || take.some(e => sameRecording(e, s))) twice.push(s)
    else if (list.length + take.length >= MOST) over.push(s)
    else take.push(s)
  }
  return { take, twice, over }
}

export function reduce(h: History, c: Change): History {
  const { past, list, future } = h
  if (c.do === 'pause') return h.typing ? { ...h, typing: null } : h
  if (c.do === 'undo') return past.length ? { past: past.slice(0, -1), list: past[past.length - 1], future: [list, ...future], typing: null } : h
  if (c.do === 'redo') return future.length ? { past: [...past, list], list: future[0], future: future.slice(1), typing: null } : h
  let next = list
  if (c.do === 'add') next = [...list, ...addable(list, c.songs).take.map((s, i) => ({ ...s, id: c.ids[i], note: null }))]
  if (c.do === 'remove') next = list.filter(e => e.id !== c.id)
  if (c.do === 'move') next = moved(list, c.id, c.to)
  if (c.do === 'note') next = list.map(e => (e.id === c.id ? { ...e, note: c.note || null } : e))
  if (c.do === 'year') next = list.map(e => (e.id === c.id && (e.year ?? null) !== c.year ? { ...e, year: c.year } : e))
  if (c.do === 'replace' && !list.some(e => e.id !== c.id && sameRecording(e, c.song))) next = list.map(e => (e.id === c.id ? { ...c.song, id: e.id, note: e.note, year: null } : e))
  if (c.do === 'load') next = c.list
  if (next === list || (next.length === list.length && next.every((e, i) => e === list[i]))) return h
  const typing = c.do === 'note' ? c.id : null
  if (typing && typing === h.typing) return { ...h, list: next, future: [] }
  return { past: [...past, list].slice(-STEPS), list: next, future: [], typing }
}

const FIELDS = ['id', 'title', 'artist', 'album', 'image', 'recording_mbid', 'spotify_track_id', 'note', 'year'] as const
/** Whether two lists would be published as the same thing. Spaces around a note do not count. */
export const sameList = (a: Draft[], b: Draft[]) => a.length === b.length && a.every((e, i) => FIELDS.every(f => (f === 'note' ? (e.note?.trim() || null) === (b[i].note?.trim() || null) : (e[f] ?? null) === (b[i][f] ?? null))))
