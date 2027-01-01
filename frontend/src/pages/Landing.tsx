import { useRef, useState } from 'react'
import { HowItWorks } from '../components/HowItWorks'
import { Icon } from '../components/Icon'
import { TOOLS, type Tool } from '../engine/registry'
import type { Health } from '../engine/server'
import { Brand } from '../layout/Brand'
import { fits, plural } from '../lib/files'
import { useAuth } from '../lib/auth'
import { STATS_ON } from '../lib/stats'

export function Landing({ files, setFiles, go, server }: { files: File[]; setFiles(f: File[]): void; go(id: string, f: File[]): void; server: Health | null | undefined }) {
  const { user } = useAuth()
  const device = TOOLS.filter(t => t.where === 'device'), remote = TOOLS.filter(t => t.where === 'server' && !t.group), ai = TOOLS.filter(t => t.group === 'ai')
  return <>
    <header className="hero">
      <nav className="bar"><Brand /><span className="bar-links">{user
        ? <><a href="#/chat">Chat</a><a className="open-app" href="#/dashboard">Open dashboard</a></>
        : <><a href="#/login">Sign in</a><a className="open-app" href="#/signup">Create account</a></>}</span></nav>
      <div className="hero-in">
        <div className="pitch">
          <h1 tabIndex={-1}>A shield for your papers</h1>
          <p>Merge, sort, lock and convert documents in your browser. {device.length} of the {TOOLS.length} tools never upload your file, and the other {remote.length + ai.length} say so before you start.</p>
        </div>
        <Envelope files={files} setFiles={setFiles} go={go} />
      </div>
    </header>
    <main id="tools">
      <HowItWorks />
      <section aria-labelledby="on-device">
        <h2 id="on-device">Done on your device</h2>
        <p className="lead">The work happens inside this browser tab. Your file isn't sent anywhere.</p>
        <List tools={device} />
      </section>
      <section className="remote" aria-labelledby="on-server">
        <h2 id="on-server">Done on our server</h2>
        <p className="lead">These need more muscle than a browser has. The file is sent without its name, kept in memory only, and deleted as soon as you collect the result.</p>
        {server === null && <p className="notice">The server isn't connected right now, so these tools can't run.</p>}
        <List tools={remote} />
      </section>
      <section className="remote" aria-labelledby="with-ai">
        <h2 id="with-ai">Done by AI on our server</h2>
        <p className="lead">The model runs on hardware we control. It can be wrong, so check what it tells you.</p>
        {server && !server.ai && <p className="notice">AI isn't switched on for this server yet.</p>}
        <List tools={ai} />
      </section>
      <section className="proof" aria-labelledby="proof">
        <h2 id="proof">Don't take our word for it</h2>
        <p>Open any tool from the first list, then turn off your Wi-Fi and run it. It still works, because there was never an upload to make.</p>
      </section>
    </main>
    <footer><Brand /><p>No adverts. We record sign-ins and which tools you use{STATS_ON ? ', and count visits without cookies' : ''}. Never your file names.</p></footer>
  </>
}

const List = ({ tools }: { tools: Tool[] }) => (
  <ul className="tools">{tools.map(t =>
    <li key={t.id}><a href={`#/${t.id}`}><Icon id={t.id} /><span><strong>{t.name}</strong><small>{t.blurb}</small></span></a></li>)}
  </ul>
)

function Envelope({ files, setFiles, go }: { files: File[]; setFiles(f: File[]): void; go(id: string, f: File[]): void }) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const matches = TOOLS.filter(t => fits(t, files))
  return (
    <div className={`envelope${over ? ' over' : ''}`}
      onDragOver={e => { e.preventDefault(); setOver(true) }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) setFiles([...e.dataTransfer.files]) }}>
      <div className="flap" />
      <div className="lining" />
      <div className="paper">
        <input ref={input} type="file" multiple hidden onChange={e => { if (e.target.files!.length) setFiles([...e.target.files!]); e.target.value = '' }} />
        {files.length === 0 ? <>
          <p className="ask">Drop a file in, and pick what to do with it</p>
          <button className="primary" onClick={() => input.current!.click()}>Choose files</button>
        </> : <div aria-live="polite">
          <p className="ask name">{files.length === 1 ? files[0].name : plural(files.length, 'file')}</p>
          {matches.length
            ? <ul className="chips">{matches.map(t => <li key={t.id}><button className={t.where} onClick={() => go(t.id, files)}>{t.name}</button></li>)}</ul>
            : <p>No tool takes {files.length === 1 ? 'this type of file' : 'this mix of files'}. Try PDFs, images or Office documents.</p>}
          <button className="quiet" onClick={() => input.current!.click()}>Choose different files</button>
        </div>}
      </div>
      <svg className="front" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path className="side" d="M0 0 50 27 100 0v40H0z" /><path className="fold" d="M0 40 45 15q5-3 10 0l45 25z" />
      </svg>
    </div>
  )
}
