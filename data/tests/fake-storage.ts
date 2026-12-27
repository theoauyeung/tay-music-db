/** An in-memory stand-in for Supabase Storage: private files that are only replaced with `upsert`. */
export class FakeStorage {
  files = new Map<string, string>()
  down = false
  storage = {
    createBucket: async () => ({ error: null }),
    from: (bucket: string) => ({
      download: async (name: string) => {
        if (this.down) return { data: null, error: { message: 'no answer', status: 500 } }
        const text = this.files.get(`${bucket}/${name}`)
        return text === undefined ? { data: null, error: { message: 'Object not found', status: 404 } } : { data: { text: async () => text }, error: null }
      },
      upload: async (name: string, body: string, o: { upsert: boolean }) => {
        if (this.down) return { error: { message: 'no answer' } }
        if (!o.upsert && this.files.has(`${bucket}/${name}`)) return { error: { message: 'The resource already exists' } }
        this.files.set(`${bucket}/${name}`, body)
        return { error: null }
      },
      list: async (folder: string, o: { limit: number; sortBy?: { order: string } }) => {
        if (this.down) return { data: null, error: { message: 'no answer' } }
        const start = `${bucket}/${folder}/`
        const names = [...new Set([...this.files.keys()].filter(k => k.startsWith(start)).map(k => k.slice(start.length).split('/')[0]))].sort()
        if (o.sortBy?.order === 'desc') names.reverse()
        return { data: names.slice(0, o.limit).map(name => ({ name, created_at: '2026-12-27T00:00:00Z' })), error: null }
      },
      remove: async (names: string[]) => { names.forEach(n => this.files.delete(`${bucket}/${n}`)); return { error: null } },
    }),
  }
}
