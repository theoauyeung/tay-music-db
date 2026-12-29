import { unstable_cache } from 'next/cache'
import { loadMeasures } from '@/analytics/site/observatory/readiness'
import { createServerClient } from '@/data/database/server'
import { getTimezone } from '@/data/database/settings'

// Counting reads the whole archive, years of imported history included, so once a day is enough. A failure is not cached.
const archive = unstable_cache(async () => {
  const timezone = await getTimezone()
  return { timezone, measures: await loadMeasures(createServerClient(), timezone) }
}, ['observatory-readiness'], { revalidate: 86400 })

/** What has been collected so far. Only for a study without a result; null when it cannot be counted. */
export const loadArchive = () => archive().catch(err => { console.error('Observatory readiness failed', err); return null })
