'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { pathOf, STUDIES } from './studies'

/** The studies used to share one page. Links such as /observatory#universe still arrive; the server never sees the part after #. */
export function OldAnchors() {
  const router = useRouter()
  useEffect(() => {
    const study = STUDIES.find(x => `#${x.anchor}` === location.hash)
    if (study) router.replace(pathOf(study))
  }, [router])
  return null
}
