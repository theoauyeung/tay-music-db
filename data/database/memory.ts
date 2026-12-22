/**
 * In-memory stand-in for the Supabase client, for the tests and the yearly design
 * preview: only the calls they use, with the NOT NULL columns, unique keys and
 * row cap of the real one. It never touches the network.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

const REQUIRED: Record<string, string[]> = {
  listens: ['listened_at', 'track_name', 'artist_name', 'source', 'canonical_key'],
  entity_listen_summary: ['entity_type', 'entity_id', 'first_listened_at', 'last_listened_at'],
  sync_log: ['sync_type', 'status'],
}
const UNIQUE: Record<string, string[][]> = {
  listens: [['canonical_key']],
  entity_listen_summary: [['entity_type', 'entity_id']],
}

export class FakeDb {
  tables: Record<string, Row[]> = {}
  private next = 1
  rows(t: string) { return (this.tables[t] ??= []) }

  from(table: string) {
    const all = this.rows(table)
    const filters: Array<(r: Row) => boolean> = []
    const sorts: Array<[string, 1 | -1]> = []
    let one = false
    let counting = false
    let window: [number, number] = [0, 999] // PostgREST's row cap
    let write: (() => Row[]) | null = null
    const cmp = (col: string, v: unknown, ok: (n: number) => boolean) => {
      const num = (x: unknown) => (typeof x === 'string' && !Number.isNaN(Date.parse(x)) ? Date.parse(x) : Number(x))
      filters.push(r => r[col] != null && ok(num(r[col]) - num(v)))
    }
    const insert = (input: Row | Row[], conflict?: string, ignore = false) => {
      const done: Row[] = []
      for (const row of Array.isArray(input) ? input : [input]) {
        const missing = (REQUIRED[table] ?? []).filter(c => row[c] == null)
        if (missing.length) throw new Error(`null value in column "${missing[0]}" violates not-null constraint`)
        const key = conflict?.split(',')
        const twin = key && all.find(r => key.every(k => r[k] === row[k]))
        if (twin) { if (!ignore) { Object.assign(twin, row); done.push(twin) } continue }
        if ((UNIQUE[table] ?? []).some(u => all.some(r => u.every(k => r[k] === row[k])))) throw new Error('duplicate key value violates unique constraint')
        const saved = { id: `id-${this.next++}`, ...row }
        all.push(saved)
        done.push(saved)
      }
      return done
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const q: any = {
      select: (_?: string, o: { count?: 'exact'; head?: boolean } = {}) => { counting = !!o.count; return q },
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
      neq: (c: string, v: unknown) => { filters.push(r => r[c] != null && r[c] !== v); return q },
      is: (c: string, v: null) => { filters.push(r => (r[c] ?? null) === v); return q },
      in: (c: string, v: unknown[]) => { filters.push(r => v.includes(r[c])); return q },
      gte: (c: string, v: unknown) => { cmp(c, v, n => n >= 0); return q },
      lte: (c: string, v: unknown) => { cmp(c, v, n => n <= 0); return q },
      lt: (c: string, v: unknown) => { cmp(c, v, n => n < 0); return q },
      order: (c: string, o: { ascending?: boolean } = {}) => { sorts.push([c, o.ascending === false ? -1 : 1]); return q },
      limit: (n: number) => { window = [0, Math.min(n, 1000) - 1]; return q },
      single: () => { one = true; return q },
      range: (a: number, b: number) => { window = [a, Math.min(b, a + 999)]; return q },
      insert: (r: Row | Row[]) => { write = () => insert(r); return q },
      upsert: (r: Row | Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) => { write = () => insert(r, o.onConflict, o.ignoreDuplicates); return q },
      update: (v: Row) => { write = () => all.filter(r => filters.every(f => f(r))).map(r => Object.assign(r, v)); return q },
      then: (resolve: (x: { data: Row[] | Row | null; error: { message: string; code?: string } | null; count?: number }) => unknown) => {
        try {
          if (counting) return Promise.resolve(resolve({ data: null, error: null, count: all.filter(r => filters.every(f => f(r))).length }))
          const found = write ? write() : all.filter(r => filters.every(f => f(r)))
            .sort((a, b) => { for (const [s, dir] of sorts) { if (a[s] !== b[s]) return a[s] < b[s] ? -dir : dir } return 0 })
            .slice(window[0], window[1] + 1)
          if (one) return Promise.resolve(resolve({ data: found[0] ? { ...found[0] } : null, error: found.length === 1 ? null : { message: 'expected one row', code: 'PGRST116' } }))
          return Promise.resolve(resolve({ data: found.map(r => ({ ...r })), error: null }))
        } catch (e) {
          return Promise.resolve(resolve({ data: null, error: { message: (e as Error).message } }))
        }
      },
    }
    return q
  }
}
