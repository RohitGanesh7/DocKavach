import { useEffect, useState } from 'react'
import { api, signedOut, useAuth } from '../lib/auth'
import { agentName, EVENTS, when } from '../lib/format'
import { navigate } from '../lib/nav'

type Data = { history: { kind: string; ip: string; agent: string; at: number }[]; sessions: { agent: string; ip: string; seen: number; here: boolean }[] }

export function Account() {
  const { user } = useAuth()
  const [data, setData] = useState<Data>()
  const [note, setNote] = useState<{ at: string; text: string; bad?: boolean }>()
  const load = () => api<Data>('/api/account').then(setData).catch(e => setNote({ at: 'top', text: e.message, bad: true }))
  useEffect(() => { document.title = 'My account | DocKavach'; load() }, [])

  const act = async (at: string, url: string, body: unknown, done: string) => {
    try { await api(url, body); setNote({ at, text: done }); await load(); return true }
    catch (e) { setNote({ at, text: (e as Error).message, bad: true }); return false }
  }
  const say = (at: string) => note?.at === at && <p className={note.bad ? 'error' : 'ok-note'} role="status">{note.text}</p>

  const password = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    if (await act('password', '/api/account/password', Object.fromEntries(new FormData(form)), 'Password changed. Other devices were signed out.')) form.reset()
  }
  const remove = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const body = Object.fromEntries(new FormData(e.currentTarget))
    if (confirm('Delete your account and its history? This cannot be undone.') && await act('delete', '/api/account/delete', body, 'Deleted.')) { navigate(''); signedOut() }
  }

  return <main className="dash">
    <header className="dash-bar"><div><h1 tabIndex={-1}>My account</h1><p>{user?.email}{user?.role === 'admin' && ', administrator'}</p></div></header>
    {say('top')}
    <section className="card">
      <div className="card-head"><h2>Where you're signed in</h2>
        {(data?.sessions.length ?? 0) > 1 && <button className="quiet" onClick={() => act('sessions', '/api/account/sign-out-others', {}, 'Other devices were signed out.')}>Sign out the others</button>}</div>
      <ul className="status-list">{data?.sessions.map((s, i) => <li key={i}><span>{agentName(s.agent)}, {s.ip}</span><em className={s.here ? 'ok' : ''}>{s.here ? 'This device' : `Active ${when(s.seen)}`}</em></li>)}</ul>
      {say('sessions')}
    </section>
    <section className="card">
      <h2>Sign-in history</h2>
      <div className="scroll"><table><thead><tr><th>What</th><th>When</th><th>Device</th><th>Address</th></tr></thead>
        <tbody>{data?.history.map((h, i) => <tr key={i} className={h.kind}><td>{EVENTS[h.kind] ?? h.kind}</td><td>{when(h.at)}</td><td>{agentName(h.agent)}</td><td>{h.ip}</td></tr>)}</tbody></table></div>
    </section>
    <div className="pair">
      <section className="card"><h2>Change password</h2>
        <form className="fields" onSubmit={password}>
          <label>Current password<input name="old" type="password" autoComplete="current-password" required /></label>
          <label>New password<input name="new" type="password" autoComplete="new-password" required minLength={8} /></label>
          {say('password')}<button className="primary">Change password</button>
        </form>
      </section>
      <section className="card danger"><h2>Delete account</h2>
        <p className="fine">Removes your account, sign-in history and tool counts. It can't be undone.</p>
        <form className="fields" onSubmit={remove}>
          <label>Your password<input name="password" type="password" autoComplete="current-password" required /></label>
          {say('delete')}<button className="primary">Delete my account</button>
        </form>
      </section>
    </div>
  </main>
}
