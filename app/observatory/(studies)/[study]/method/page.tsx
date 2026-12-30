import type { Metadata } from 'next'
import Link from 'next/link'
import type { Envelope } from '@/analytics/site/observatory/schemas'
import { readResult } from '@/analytics/site/observatory/store'
import { Method, statusOf } from '@/app/observatory/StudyPage'
import { pathOf, STUDIES, type Study } from '@/app/observatory/studies'
import s from '@/app/observatory/observatory.module.css'
import { BehindTheModel } from '../../states/BehindTheModel'

interface Props { params: Promise<{ study: string }> }

export const dynamicParams = false
/** The Forecast explains itself on a page of its own design. */
export const generateStaticParams = () => STUDIES.filter(x => x.anchor !== 'forecast').map(x => ({ study: x.anchor }))
const find = async ({ params }: Props) => { const { study } = await params; return STUDIES.find(x => x.anchor === study) as Study }

/** Reached only by the button on the study's page, so search engines are asked to leave it out. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: `Methodology: ${(await find(props)).title} · The Observatory`, robots: { index: false } }
}

export default async function MethodPage(props: Props) {
  const study = await find(props), e = await readResult(study.feature)
  return (
    <article className={s.article}>
      <header className={s.title}>
        <p className={s.label}>{study.title.toUpperCase()}</p>
        <h1>Methodology and validation</h1>
        <p className={s.meta}><span>{statusOf(e)}</span><Link href={pathOf(study)} className={s.button}>Back to the study</Link></p>
      </header>
      {e && study.feature === 'listening_states' ? <BehindTheModel envelope={e as Envelope<'listening_states'>} /> : <Method study={study} envelope={e} />}
    </article>
  )
}
