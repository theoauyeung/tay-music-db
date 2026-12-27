/**
 * Finds release years that the publication of the hundred had no time for. Run daily.
 *   npx tsx --env-file=.env.local --tsconfig tsconfig.workers.json data/jobs/hundred-years.ts
 */
import { createServerClient } from '@/data/database/server'
import { current } from '@/data/hundred/store'
import { fillYears } from '@/data/hundred/years'

async function main() {
  const db = createServerClient(), collection = await current(db)
  const { found, left } = collection ? await fillYears(db, collection.entries, 10 * 60_000) : { found: 0, left: 0 }
  console.log(`Release years: ${found} looked up, ${left} left`)
}
main().catch(e => { console.error(e); process.exit(1) })
