import { localDate } from '@/analytics/site/calendar'

/** Today in the archive timezone. OBSERVATORY_TODAY=2027-01-01 tries another day, only together with OBSERVATORY_LOCAL. */
export const today = () => (process.env.OBSERVATORY_LOCAL && process.env.OBSERVATORY_TODAY) || localDate(new Date(), 'America/Los_Angeles')
export const thisYear = () => Number(today().slice(0, 4))
