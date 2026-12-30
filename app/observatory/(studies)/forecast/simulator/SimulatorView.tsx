'use client'

import { useState } from 'react'
import type { Name } from '@/analytics/site/observatory/forecast'
import { day } from '@/app/observatory/parts'
import { Pick } from '../pieces'
import { dateOf, daysLeft } from '../words'
import s from '../forecast.module.css'
import { Multiverse } from './Multiverse'
import { ScenarioRoom } from './ScenarioRoom'

export interface SimulatorProps {
  year: number; names: Record<string, Name>; leaders: string[]; decided: boolean; past: boolean; opening: string
  dates: Array<{ as_of: string; how: 'published' | 'replayed'; made_on: string; file: string }>
}

export function SimulatorView({ year, names, leaders, decided, past, opening, dates }: SimulatorProps) {
  const [date, setDate] = useState(opening), d = dates.find(x => x.as_of === date)!, newest = dates[dates.length - 1], left = daysLeft(d.as_of, year)
  return (
    <>
      <div className={s.standpoint}>
        <Pick label="Seen from" value={date} onChange={setDate}>{[...dates].reverse().map(x => <option key={x.as_of} value={x.as_of}>{!past && x === newest ? `Today’s forecast (${dateOf(x, year)})` : dateOf(x, year)}</option>)}</Pick>
        <p>{left} {left === 1 ? 'day' : 'days'} of {year} left to simulate. {d.how === 'published' ? 'This is the official forecast.' : `Reconstructed on ${day(d.made_on)} from plays up to that date only.`}
          {decided && d !== newest && (past ? ' The page opens on a date when the race was still open.' : ' The race for this year is as good as decided, so this page opens on a date when it was not.')}</p>
      </div>
      <Multiverse file={d.file} names={names} leaders={leaders} year={year} />
      <ScenarioRoom file={d.file} names={names} leaders={leaders} year={year} />
    </>
  )
}
