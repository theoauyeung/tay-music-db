import type { Metadata } from 'next'
import { DEFAULT_STAGE, PreviewPage } from './PreviewPage'

export const metadata: Metadata = { title: 'Design preview · The Annual Edition', robots: { index: false } }
// Built once; the masthead changes when the first edition opens, so it cannot stay fixed.
export const revalidate = 3600

export default function YearlyPreview() {
  return <PreviewPage stage={DEFAULT_STAGE} />
}
