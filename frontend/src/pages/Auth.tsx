import { useEffect, useState } from 'react'
import { Brand } from '../layout/Brand'
import { signIn, useAuth } from '../lib/auth'

export function Auth({ mode }: { mode: 'login' | 'signup' }) {
  const { signup, offline } = useAuth()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const creating = mode === 'signup'
  useEffect(() => { document.title = `${creating ? 'Create account' : 'Sign in'} | DocKavach`; setError('') }, [creating])

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget)) as { email: string; password: string; name?: string }
    setBusy(true); setError('')
    try { await signIn(mode, data) } catch (err) { setError((err as Error).message); setBusy(false) }
  }

  return <main className="auth">
    <section className="auth-side">
      <Brand />
      <h2>A shield for your papers</h2>
      <ul>
        <li>Most tools run in your browser, so the file never leaves your device.</li>
        <li>Server tools delete your file once you collect it.</li>
        <li>Your account history shows every sign-in.</li>
      </ul>
    </section>
    <section className="auth-main">
      <form key={mode} onSubmit={submit}>
        <h1 tabIndex={-1}>{creating ? 'Create your account' : 'Sign in'}</h1>
        {import.meta.env.VITE_PREVIEW && <p className="notice">Preview only: nothing is checked or saved. Type any made-up details.</p>}
        {offline && <p className="notice">The server can't be reached, so signing in won't work right now.</p>}
        {creating && !signup ? <p>New accounts are switched off. Ask the administrator for one.</p> : <>
          {creating && <label>Your name<input name="name" autoComplete="name" required maxLength={80} /></label>}
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={200} /></label>
          <label>Password<input name="password" type={show ? 'text' : 'password'} autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 8 : 1} maxLength={200} />
            {creating && <small>At least 8 characters.</small>}</label>
          <label className="check"><input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} />Show password</label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}</button>
          {creating && <p className="fine">We keep your name, email, a scrambled form of your password, sign-in times with internet address and browser, and which tools you use. Never your documents or file names. The administrator can see these details. You can delete your account at any time.</p>}
        </>}
        <p>{creating ? <>Already have an account? <a href="#/login">Sign in</a></> : signup ? <>New here? <a href="#/signup">Create an account</a></> : 'Forgot your password? Ask the administrator.'}</p>
        <p><a href="#/">Back to the home page</a></p>
      </form>
    </section>
  </main>
}
