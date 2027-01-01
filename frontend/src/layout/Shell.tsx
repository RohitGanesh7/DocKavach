import { useEffect, useState } from 'react'
import { CATEGORIES } from '../lib/categories'
import type { Health } from '../engine/server'
import { signOut, useAuth } from '../lib/auth'
import { Brand } from './Brand'

/** The app frame: navigation on the left, the current page on the right. */
export function Shell({ current, server, children }: { current: string; server: Health | null | undefined; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const { user } = useAuth()
  useEffect(() => setOpen(false), [current])
  const link = (to: string, label: string) => <a href={`#/${to}`} aria-current={current === to ? 'page' : undefined}>{label}</a>

  return <div className="app">
    <header className="side">
      <div className="side-top"><Brand />
        <button className="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Menu</button></div>
      <nav className={open ? 'side-nav open' : 'side-nav'} aria-label="Main">
        <div className="main-links">{link('dashboard', 'Dashboard')}{link('chat', 'Chat')}{user?.role === 'admin' && link('admin', 'Admin')}</div>
        {CATEGORIES.map(c => <details key={c.name} open={c.tools.some(t => t.id === current) || undefined}>
          <summary>{c.name}<small>{c.tools.length}</small></summary>
          {c.tools.map(t => <a key={t.id} href={`#/${t.id}`} aria-current={current === t.id ? 'page' : undefined}>{t.name}</a>)}
        </details>)}
      </nav>
      {user && <div className={open ? 'who open' : 'who'}>
        <a href="#/account" aria-current={current === 'account' ? 'page' : undefined}><b aria-hidden="true">{user.name[0].toUpperCase()}</b><span>{user.name}<small>My account</small></span></a>
        <button onClick={signOut}>Sign out</button>
      </div>}
      <p className={server ? 'state on' : 'state'}><i />{server === undefined ? 'Checking the server' : server ? `Server connected${server.ai ? ', AI on' : ''}` : 'On-device tools only'}</p>
    </header>
    <div className="page-area">{children}</div>
  </div>
}
