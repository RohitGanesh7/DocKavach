import { useEffect, useState } from 'react'
import { TOOLS } from '../engine/registry'
import { api, useAuth } from '../lib/auth'
import { agentName, EVENTS, when } from '../lib/format'
import { plural } from '../lib/files'

type Person = { id: number; name: string; email: string; role: string; disabled: number; created: number; last_login: number | null; seen: number | null; tasks: number }
type Entry = { id: number; kind: string; email: string; name: string | null; ip: string; agent: string; at: number }
type Data = {
  totals: { users: number; online: number; logins: number; failed: number; tasks: number }
  days: { at: number; logins: number; failed: number }[]; users: Person[]; events: Entry[]; tools: { tool: string; n: number }[]; ratings?: { tool: string; avg: number; n: number }[]
}

export function Admin() {
  const { user } = useAuth()
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'signins' | 'people'>('signins')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState('')
  const load = () => api<Data>('/api/admin/overview').then(d => { setData(d); setError('') }).catch(e => setError(e.message))
  useEffect(() => {
    document.title = 'Admin | DocKavach'
    load()
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [])

  const block = async (p: Person) => {
    if (!p.disabled && !confirm(`Block ${p.email}? They are signed out at once and can't sign in.`)) return
    try { await api(`/api/admin/users/${p.id}`, { disabled: !p.disabled }); await load() } catch (e) { setError((e as Error).message) }
  }

  const q = query.trim().toLowerCase()
  const has = (...v: (string | null)[]) => v.join(' ').toLowerCase().includes(q)
  const events = data?.events.filter(e => (!kind || e.kind === kind) && has(e.name, e.email, e.ip)) ?? []
  const people = data?.users.filter(p => has(p.name, p.email)) ?? []
  const top = Math.max(4, ...(data?.days.map(d => d.logins + d.failed) ?? []))
  const most = Math.max(1, ...(data?.tools.map(t => t.n) ?? []))
  const date = (s: number) => new Date(s * 1000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

  return <main className="dash">
    <header className="dash-bar">
      <div><h1 tabIndex={-1}>Who signed in</h1><p>Updates every 30 seconds.</p></div>
      {!import.meta.env.VITE_PREVIEW && <a className="ghost" href="/api/admin/signins.csv" download>Download sign-ins (CSV)</a>}
    </header>
    {import.meta.env.VITE_PREVIEW && <p className="notice">Preview: these people and numbers are made up.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {data && <>
      <dl className="tally">
        {([['Accounts', data.totals.users], ['Active in last 15 minutes', data.totals.online], ['Sign-ins today', data.totals.logins], ['Wrong passwords today', data.totals.failed], ['Tasks in 30 days', data.totals.tasks]] as const)
          .map(([label, n]) => <div key={label} className={label.startsWith('Wrong') && n ? 'warn' : ''}><dt>{label}</dt><dd>{n}</dd></div>)}
      </dl>
      <div className="charts">
        <section className="card">
          <h2>Last 14 days</h2>
          <p className="legend"><span><i />Sign-ins</span><span><i className="bad" />Wrong passwords</span></p>
          <ol className="columns">{data.days.map(d => <li key={d.at} title={`${date(d.at)}: ${plural(d.logins, 'sign-in')}, ${d.failed} wrong`}>
            <span><i className="bad" style={{ height: `${d.failed / top * 120}px` }} /><i style={{ height: `${d.logins / top * 120}px` }} /></span><small>{new Date(d.at * 1000).getDate()}</small>
            <b className="sr">{date(d.at)}: {d.logins} sign-ins, {d.failed} wrong</b></li>)}</ol>
        </section>
        <section className="card">
          <h2>Most used tools</h2>
          {data.tools.length === 0 ? <p className="fine">No tasks finished yet.</p>
            : <ul className="ranking">{data.tools.map(t => <li key={t.tool}><span>{TOOLS.find(x => x.id === t.tool)?.name ?? t.tool}</span><b>{t.n}</b><i style={{ width: `${t.n / most * 100}%` }} /></li>)}</ul>}
        </section>
        <section className="card">
          <h2>Top rated tools</h2>
          {!data.ratings?.length ? <p className="fine">No ratings yet.</p>
            : <ul className="ranking">{data.ratings.map(r => <li key={r.tool}><span>{TOOLS.find(x => x.id === r.tool)?.name ?? r.tool}</span><b>{r.avg.toFixed(1)} ★ ({r.n})</b><i style={{ width: `${r.avg / 5 * 100}%` }} /></li>)}</ul>}
        </section>
      </div>
      <section className="card">
        <div className="table-head">
          <div className="filters" role="group" aria-label="Show">
            <button aria-pressed={tab === 'signins'} onClick={() => setTab('signins')}>Sign-in log</button>
            <button aria-pressed={tab === 'people'} onClick={() => setTab('people')}>Accounts</button>
          </div>
          {tab === 'signins' && <select value={kind} onChange={e => setKind(e.target.value)} aria-label="What happened"><option value="">Everything</option>{Object.entries(EVENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name or email" aria-label="Search" />
        </div>
        <div className="scroll">{tab === 'signins'
          ? <table><thead><tr><th>Person</th><th>What</th><th>When</th><th>Device</th><th>Address</th></tr></thead>
            <tbody>{events.map(e => <tr key={e.id} className={e.kind}><td>{e.name ?? 'No account'}<small>{e.email}</small></td><td>{EVENTS[e.kind] ?? e.kind}</td><td>{when(e.at)}</td><td>{agentName(e.agent)}</td><td>{e.ip}</td></tr>)}</tbody></table>
          : <table><thead><tr><th>Person</th><th>Joined</th><th>Last sign-in</th><th>Tasks</th><th><span className="sr">Action</span></th></tr></thead>
            <tbody>{people.map(p => <tr key={p.id} className={p.disabled ? 'blocked' : ''}><td>{p.name}<small>{p.email}{p.role === 'admin' && ', administrator'}{p.disabled ? ', blocked' : ''}</small></td><td>{date(p.created)}</td><td>{p.last_login ? when(p.last_login) : 'Never'}</td><td>{p.tasks}</td>
              <td>{p.id !== user?.id && <button className="quiet" onClick={() => block(p)}>{p.disabled ? 'Unblock' : 'Block'}</button>}</td></tr>)}</tbody></table>}
          {(tab === 'signins' ? events : people).length === 0 && <p className="hint">Nothing matches.</p>}
        </div>
      </section>
    </>}
  </main>
}
