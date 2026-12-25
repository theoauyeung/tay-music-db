import { NextRequest, NextResponse } from 'next/server'
import { getPeriodStats } from '@/analytics/site/saved'
import { cacheUntilMidnight, getCurrentYear, getCurrentMonth, getCurrentWeek, isYearlyComingSoon, navigatePeriod, upToLastWeek } from '@/analytics/site/periods'
import { getTimezone } from '@/data/database/settings'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ period: string }> }
) {
  const { period: periodType } = await params
  const { searchParams } = req.nextUrl
  const offset = parseInt(searchParams.get('offset') ?? '0') // e.g. -1 = previous period
  const timezone = await getTimezone()

  if (!['yearly', 'monthly', 'weekly'].includes(periodType)) {
    return NextResponse.json({ error: 'Invalid period' }, { status: 400 })
  }

  // Check yearly coming-soon state
  if (periodType === 'yearly' && offset === 0 && isYearlyComingSoon(timezone)) {
    return NextResponse.json({ comingSoon: true, available: false }, {
      headers: { 'Cache-Control': cacheUntilMidnight(timezone) }
    })
  }

  let period = periodType === 'yearly'
    ? getCurrentYear(timezone)
    : periodType === 'monthly'
      ? getCurrentMonth(timezone)
      : getCurrentWeek(timezone)

  // Apply navigation offset
  for (let i = 0; i < Math.abs(offset); i++) {
    period = navigatePeriod(period, offset < 0 ? 'prev' : 'next', timezone)
  }

  // Weeks join the current month when they are over
  const stats = await getPeriodStats(upToLastWeek(period, timezone), timezone)

  return NextResponse.json(stats, {
    headers: { 'Cache-Control': cacheUntilMidnight(timezone) }
  })
}
