import type { Metadata } from 'next'
import { STAGES, type Stage } from '../mock'
import { PreviewPage } from '../PreviewPage'

export const metadata: Metadata = { title: 'Design preview · The Annual Edition', robots: { index: false } }
// Built once; the masthead changes when the first edition opens, so it cannot stay fixed.
export const revalidate = 3600
// Only the four stages exist; anything else is not found.
export const dynamicParams = false
export const generateStaticParams = () => Object.keys(STAGES).map(stage => ({ stage }))

export default async function YearlyPreviewStage({ params }: { params: Promise<{ stage: string }> }) {
  return <PreviewPage stage={(await params).stage as Stage} />
}
