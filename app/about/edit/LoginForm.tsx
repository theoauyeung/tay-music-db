'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { call, message } from './api'
import s from './edit.module.css'

/** `onDone`: for logging in again without leaving the editor. */
export function LoginForm({ configured = true, onDone }: { configured?: boolean; onDone?: () => void }) {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await call('login', { password })
      if (onDone) onDone()
      else router.refresh()
    } catch (e) { setError(message(e)); setBusy(false) }
  }

  return (
    <form className={s.login} onSubmit={submit}>
      <h1>{onDone ? 'Please log in again.' : 'Edit collection'}</h1>
      {!configured && <p className={s.hint}>The password is not set up yet. Add OWNER_PASSWORD, at least 12 characters long, to the site’s environment.</p>}
      {onDone && <p className={s.hint}>Your session has ended. Your changes are still here.</p>}
      <label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password" required autoFocus value={password} onChange={e => setPassword(e.target.value)} disabled={!configured} />
      <p role="alert" className={s.error}>{error}</p>
      <button type="submit" className={s.primary} disabled={busy || !configured}>{busy ? 'One moment…' : 'Log in'}</button>
      {!onDone && <Link href="/about" className={s.quiet}>Back to About</Link>}
    </form>
  )
}
