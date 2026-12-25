import { useEffect, useRef, useState } from 'react'
import { HowItWorks } from '../components/HowItWorks'
import { Icon } from '../components/Icon'
import { TOOLS, type Tool } from '../engine/registry'
import type { Health } from '../engine/server'
import { api, useAuth } from '../lib/auth'
import { agentName, when } from '../lib/format'
import { clearRuns, togglePin, useActivity, type Run } from '../lib/activity'
import { CATEGORIES, categoryOf } from '../lib/categories'
import { fits, plural, size } from '../lib/files'
import { loadRatings, useRatings } from '../lib/ratings'

const byId = (id: string) => TOOLS.find(t => t.id === id)
const onDevice = TOOLS.filter(t => t.where === 'device').length

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60000)
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? plural(Math.round(m / 60), 'hour') + ' ago' : new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

type Props = { files: File[]; setFiles(f: File[]): void; go(id: string, f: File[]): void; server: Health | null | undefined }

export function Dashboard({ files, setFiles, go, server }: Props) {
  const { runs, pins } = useActivity()
  const { user } = useAuth()
  useEffect(() => { document.title = 'Dashboard | DocKavach' }, [])
  const hour = new Date().getHours()

  return <main className="dash">
    <header className="dash-bar">
      <div>
        <h1 tabIndex={-1}>{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {user?.name.split(' ')[0]}</h1>
        <p>{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
      <a className="ghost" href="/chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v13H11l-5 4v-4H3z" /></svg>Ask for help</a>
    </header>

    <LastSignIn />
    <Desk files={files} setFiles={setFiles} go={go} />
    <Quick files={files} go={go} />

    <div className="insights">
      <Week runs={runs} />
      <Privacy runs={runs} />
      <Status server={server} />
    </div>

    <div className="lists">
      <Recent runs={runs} />
      <Pinned pins={pins} />
    </div>

    <Library pins={pins} />
    <HowItWorks />
  </main>
}

/** Shows the sign-in before this one, so a stranger using the account gets noticed. */
function LastSignIn() {
  const [last, setLast] = useState<{ at: number; ip: string; agent: string }>()
  useEffect(() => {
    api<{ history: { kind: string; at: number; ip: string; agent: string }[] }>('/api/account')
      .then(a => setLast(a.history.filter(e => e.kind === 'login' || e.kind === 'signup')[1])).catch(() => {})
  }, [])
  if (!last) return null
  return <p className="lastin">Last sign-in: {when(last.at)} on {agentName(last.agent)}, from {last.ip}. <a href="/account">Not you?</a></p>
}

/** The drop area, drawn as a desk with the file on it. */
function Desk({ files, setFiles, go }: Pick<Props, 'files' | 'setFiles' | 'go'>) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const matches = TOOLS.filter(t => fits(t, files))
  const total = files.reduce((n, f) => n + f.size, 0)

  return <section className={over ? 'deskband over' : 'deskband'} aria-label="Add files"
    onDragOver={e => { e.preventDefault(); setOver(true) }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={e => { e.preventDefault(); e.stopPropagation(); setOver(false); if (e.dataTransfer.files.length) setFiles([...e.dataTransfer.files]) }}>
    <div className="deskcopy">
      <input ref={input} type="file" multiple hidden onChange={e => { if (e.target.files!.length) setFiles([...e.target.files!]); e.target.value = '' }} />
      {files.length === 0 ? <>
        <h2>Drop a file on your desk</h2>
        <p>PDF, images or Office documents. {onDevice} of {TOOLS.length} tools work without uploading anything.</p>
        <button className="light" onClick={() => input.current!.click()}>Choose files</button>
      </> : <div aria-live="polite">
        <h2>{files.length === 1 ? files[0].name : plural(files.length, 'file')}</h2>
        <p>{size(total)}. {matches.length ? 'Pick what to do next.' : 'No tool takes this mix of files.'}</p>
        {matches.length > 0 && <ul className="chips">{matches.map(t => <li key={t.id}><button className={t.where} onClick={() => go(t.id, files)}>{t.name}</button></li>)}</ul>}
        <button className="textlink" onClick={() => input.current!.click()}>Choose different files</button>
        <button className="textlink" onClick={() => setFiles([])}>Remove</button>
      </div>}
    </div>
    <svg className="art" viewBox="0 0 320 240" aria-hidden="true">
      <g transform="rotate(-11 110 110)"><rect className="sheet-a" x="52" y="28" width="118" height="156" rx="4" />
        <path className="ink" d="M68 56h62M68 72h84M68 86h84M68 100h56M68 122h84M68 136h70" /></g>
      <g transform="rotate(8 205 100)"><rect className="sheet-b" x="146" y="14" width="118" height="156" rx="4" />
        <path className="ink" d="M162 42h50" /><rect className="pic" x="162" y="56" width="86" height="56" rx="2" />
        <path className="ink" d="m166 108 24-30 18 20 12-12 24 22M162 130h86M162 144h58" /><circle className="seal" cx="238" cy="146" r="15" /><path className="tick" d="m231 146 5 5 9-10" /></g>
      <path className="env" d="M34 132 160 192l126-60v92H34z" /><path className="fold" d="m34 224 100-44m152 44-100-44" />
    </svg>
  </section>
}

const QUICK: [string, string][] = [['edit', 'Sign a form'], ['merge', 'Join PDFs'], ['scan', 'Scan paper'], ['compress', 'Make it smaller']]

function Quick({ files, go }: Pick<Props, 'files' | 'go'>) {
  return <section aria-labelledby="quick">
    <h2 id="quick">Quick start</h2>
    <ul className="quick">{QUICK.map(([id, title]) => {
      const t = byId(id)!
      return <li key={id}><button onClick={() => go(id, fits(t, files) ? files : [])}>
        <span className={`thumb ${id}`} aria-hidden="true"><i /><i /><i /></span>
        <strong>{title}</strong><small>{t.blurb}</small></button></li>
    })}</ul>
  </section>
}

function Week({ runs }: { runs: Run[] }) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 6 + i)
    const end = new Date(d); end.setDate(end.getDate() + 1)
    return { label: d.toLocaleDateString('en-IN', { weekday: 'short' }), n: runs.filter(r => r.at >= +d && r.at < +end).length }
  })
  const total = days.reduce((n, d) => n + d.n, 0), top = Math.max(4, ...days.map(d => d.n))
  return <section className="card">
    <h2>Last 7 days</h2>
    <p className="big">{total}<span>{total === 1 ? 'task' : 'tasks'} finished</span></p>
    <ol className="bars">{days.map((d, i) => <li key={i} title={`${d.label}: ${plural(d.n, 'task')}`}>
      <b>{d.n || ''}</b><i style={{ height: `${Math.max(3, d.n / top * 64)}px` }} className={d.n ? '' : 'none'} /><small>{d.label}</small></li>)}</ol>
  </section>
}

function Privacy({ runs }: { runs: Run[] }) {
  const local = runs.filter(r => byId(r.id)?.where === 'device').length, sent = runs.length - local
  const share = runs.length ? Math.round(local / runs.length * 100) : 0
  return <section className="card">
    <h2>Where your files went</h2>
    <div className="donut-row">
      <svg className="donut" viewBox="0 0 42 42" role="img" aria-label={runs.length ? `${share}% stayed on your device` : 'No tasks yet'}>
        <circle className={runs.length ? 'away' : 'idle'} cx="21" cy="21" r="15.915" />
        {local > 0 && <circle className="kept" cx="21" cy="21" r="15.915" strokeDasharray={`${share} ${100 - share}`} strokeDashoffset="25" />}
        <text x="21" y="24.500">{runs.length ? `${share}%` : '—'}</text>
      </svg>
      <dl>
        <div><dt><i className="kept" />Stayed on device</dt><dd>{local}</dd></div>
        <div><dt><i className="away" />Sent to server</dt><dd>{sent}</dd></div>
      </dl>
    </div>
    <p className="fine">Counted in this browser only. File names are never saved.</p>
  </section>
}

function Status({ server }: { server: Props['server'] }) {
  const rows: [string, string, boolean][] = [
    ['Tools on your device', 'Ready', true],
    ['Server tools', server ? 'Online' : server === null ? 'Offline' : 'Checking', !!server],
    ['AI assistant', server?.ai ? 'On' : 'Off', !!server?.ai],
  ]
  return <section className="card">
    <h2>System status</h2>
    <ul className="status-list">{rows.map(([name, value, ok]) => <li key={name}><span>{name}</span><em className={ok ? 'ok' : 'off'}><i />{value}</em></li>)}</ul>
    <p className="fine">{server
      ? `Files up to ${server.maxMb} MB. Uncollected results are deleted after ${server.keepMinutes} minutes.`
      : 'Server and AI tools need the backend to be running.'}</p>
  </section>
}

function Recent({ runs }: { runs: Run[] }) {
  return <section className="card">
    <div className="card-head"><h2>Recent activity</h2>{runs.length > 0 && <button className="quiet" onClick={clearRuns}>Clear</button>}</div>
    {runs.length === 0
      ? <div className="nothing"><p>No tasks yet</p><small>Finish your first task and it appears here.</small><a href="/merge">Try merging two PDFs</a></div>
      : <table><thead><tr><th>Tool</th><th>Processed</th><th>When</th><th><span className="sr">Open</span></th></tr></thead>
        <tbody>{runs.slice(0, 6).map((r, i) => {
          const t = byId(r.id)
          return t && <tr key={`${r.at}-${i}`}>
            <td><Icon id={t.id} />{t.name}</td>
            <td><em className={t.where}>{t.where === 'device' ? 'Device' : 'Server'}</em></td>
            <td>{ago(r.at)}</td>
            <td><a href={`/${t.id}`} aria-label={`Open ${t.name}`}>Open</a></td>
          </tr>
        })}</tbody></table>}
  </section>
}

function Pinned({ pins }: { pins: string[] }) {
  const list = pins.map(byId).filter((t): t is Tool => !!t)
  return <section className="card">
    <h2>Pinned tools</h2>
    {list.length === 0 ? <div className="nothing"><p>Nothing pinned</p><small>Press the star on any tool below to keep it here.</small></div>
      : <ul className="pinned">{list.map(t => <li key={t.id}><a href={`/${t.id}`}><Icon id={t.id} /><span>{t.name}<small>{categoryOf(t)}</small></span></a></li>)}</ul>}
  </section>
}

function Library({ pins }: { pins: string[] }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('All')
  const { tools: ratings, loaded } = useRatings()
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!loaded) void loadRatings() }, [loaded])
  // Press "/" anywhere on the dashboard to search.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); box.current?.focus() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  const q = query.trim().toLowerCase()
  const shown = CATEGORIES.filter(c => group === 'All' || c.name === group)
    .flatMap(c => c.tools.filter(t => `${t.name} ${t.blurb} ${c.name}`.toLowerCase().includes(q)))

  return <section className="library" aria-labelledby="library">
    <div className="library-head">
      <h2 id="library">All tools</h2>
      <input ref={box} type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search tools (press /)" aria-label="Search tools" />
    </div>
    <div className="filters" role="group" aria-label="Filter by type">
      {['All', ...CATEGORIES.map(c => c.name)].map(n => <button key={n} aria-pressed={group === n} onClick={() => setGroup(n)}>{n}</button>)}
    </div>
    <ul className="tiles">{shown.map(t => {
      const r = ratings[t.id]
      return <li key={t.id} className={`tile ${t.where}`}>
      <a href={`/${t.id}`}><span className="badge"><Icon id={t.id} /></span>
        <span><strong>{t.name}</strong><small>{t.blurb}</small><em>{t.where === 'device' ? 'On your device' : t.ai ? 'AI on server' : 'On server'}{r ? ` · ★ ${r.avg.toFixed(1)} (${r.count})` : ''}</em></span></a>
      <button className="pin" aria-pressed={pins.includes(t.id)} aria-label={`Pin ${t.name}`} onClick={() => togglePin(t.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.700 5.800 6.300.7-4.700 4.300 1.300 6.200-5.600-3.200L6.400 20l1.3-6.200L3 9.5l6.3-.7z" /></svg></button>
    </li>})}</ul>
    {!shown.length && <p className="hint">No tool matches “{query}”. Try a simpler word.</p>}
  </section>
}
