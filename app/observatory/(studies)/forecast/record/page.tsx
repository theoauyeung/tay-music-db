import type { Metadata } from 'next'
import { Record } from '../views'

export const metadata: Metadata = { title: 'Track Record · Year-End Forecast', description: 'What earlier forecasts said, and what happened.' }
export default function RecordPage() { return <Record /> }
