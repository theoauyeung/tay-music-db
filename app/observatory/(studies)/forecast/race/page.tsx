import type { Metadata } from 'next'
import { Race } from '../views'

export const metadata: Metadata = { title: 'The Race · Year-End Forecast', description: 'Who finishes the year first, and how the chances have moved.' }
export default function RacePage() { return <Race /> }
