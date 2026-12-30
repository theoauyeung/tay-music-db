import type { Metadata } from 'next'
import { Simulator } from '../views'

export const metadata: Metadata = { title: 'Simulator · Year-End Forecast', description: 'Two thousand possible years, one by one, and what a change of habits would do to them.' }
export default function SimulatorPage() { return <Simulator /> }
