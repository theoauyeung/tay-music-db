import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import { COOKIE, isConfigured, isOwner } from '@/app/owner'
import { Masthead } from '@/app/components/Masthead'
import { createServerClient } from '@/data/database/server'
import { toDraft } from '@/data/hundred/collection'
import { current } from '@/data/hundred/store'
import { readYears } from '@/data/hundred/years'
import { Editor } from './Editor'
import { LoginForm } from './LoginForm'

export const metadata: Metadata = { title: 'Edit collection · Tay Music DB', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

/** Hiding the editor is only a courtesy: every endpoint it uses checks the session again. */
export default async function EditPage() {
  const owner = isConfigured() && await isOwner((await cookies()).get(COOKIE)?.value)
  const db = createServerClient()
  const [collection, years] = owner ? await Promise.all([current(db), readYears(db)]) : [null, {}]
  return (
    <div className="ed-wrap">
      <Masthead current="about" issue="EDITING" />
      {owner ? <Editor version={collection?.version ?? 0} published={(collection?.entries ?? []).map(toDraft)} years={years} /> : <LoginForm configured={isConfigured()} />}
    </div>
  )
}
