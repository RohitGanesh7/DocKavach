import { useEffect, useRef, useState } from 'react'
import { countDone } from '../lib/stats'
import { countTask } from '../lib/auth'
import { useAssistant } from '../engine/assistant'
import { TOOLS } from '../engine/registry'
import type { Health } from '../engine/server'
import { record } from '../lib/activity'
import { fits, save, size, type Output } from '../lib/files'

const IDEAS = ['How do I sign a form?', 'Make my PDF smaller', 'Lock a file with a password', 'Turn photos into one PDF', 'Translate a document to Telugu', 'Make certificates from a list']

export function ChatPage({ server, go }: { server: Health | null | undefined; go(id: string, f: File[]): void }) {
  const { turns, setTurns, busy, setBusy, ai, send } = useAssistant(server)
  const [text, setText] = useState('')
  const [file, setFile] = useState<File>()
  const [step, setStep] = useState('')
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController>(undefined)
  useEffect(() => { document.title = 'Chat | DocKavach' }, [])
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'nearest' }) }, [turns, busy])

  // With AI on, a question about an attached PDF goes to the "Chat with PDF" tool.
  const askFile = async (question: string, f: File) => {
    const c = (abort.current = new AbortController())
    const next = [...turns, { role: 'user' as const, content: question, local: true }]
    setTurns(next); setBusy(true); setError('')
    try {
      const tool = TOOLS.find(t => t.id === 'ai-chat')!
      const out: Output[] = await tool.run([f], { option: question }, { say: setStep, signal: c.signal, pages: [], quads: new Map(), items: [], fills: {} })
      record(tool.id); countDone(tool.id); countTask(tool.id)
      setTurns([...next, { role: 'assistant', local: true, content: out[0].text ?? `Saved ${out[0].name}` }])
      if (out[0].text === undefined) save(out[0])
    } catch (e) {
      if (!c.signal.aborted) setTurns([...next, { role: 'assistant', local: true, content: (e as Error).message }])
    } finally { setBusy(false); setStep('') }
  }
  const ask = (q: string) => {
    if (!q.trim() || busy) return
    setText('')
    if (ai && file) askFile(q.trim(), file); else send(q)
  }
  const attach = (list: File[]) => {
    const f = list[0]
    if (!f) return
    if (ai && !f.name.toLowerCase().endsWith('.pdf')) return setError('Attach a PDF to ask questions about it.')
    if (server && f.size > server.maxMb * 1048576) return setError(`The server takes files up to ${server.maxMb} MB.`)
    setError(''); setFile(f)
  }
  const usable = file ? TOOLS.filter(t => fits(t, [file])) : []

  return <main className={over ? 'talk over' : 'talk'}
    onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={e => { e.preventDefault(); setOver(false); attach([...e.dataTransfer.files]) }}>
    <header className="talk-head">
      <div><h1 tabIndex={-1}>Chat</h1><p>{ai ? "Messages and attached files go to our server's AI and aren't stored. Answers can be wrong."
        : 'AI is off, so this finds the right tool for you. Nothing is sent anywhere.'}</p></div>
      {turns.length > 0 && <button className="quiet" disabled={busy} onClick={() => { setTurns([]); setFile(undefined) }}>New chat</button>}
    </header>

    <div className="talk-log" role="log" aria-live="polite">
      {turns.length === 0 && <div className="welcome">
        <h2>{ai ? 'Ask about your files or about the tools' : 'Tell me what you want to do'}</h2>
        <ul>{IDEAS.map(i => <li key={i}><button onClick={() => send(i)} disabled={busy}>{i}</button></li>)}</ul>
      </div>}
      {turns.map((t, i) => <div key={i} className={`msg ${t.role}`}>
        {t.role === 'assistant' && <span className="face" aria-hidden="true"><svg viewBox="0 0 32 24"><path d="M1 1h30v22H1zM1 2l15 12L31 2" /></svg></span>}
        <div><p>{t.content}</p>
          {t.tools && t.tools.length > 0 && <ul className="chips">{t.tools.map(x => <li key={x.id}><button className={x.where} onClick={() => go(x.id, file && fits(x, [file]) ? [file] : [])}>{x.name}</button></li>)}</ul>}</div>
      </div>)}
      {busy && <p className="status"><i className="spin" />{step || 'Thinking'}</p>}
      <div ref={end} />
    </div>

    <div className="composer">
      {error && <p className="error" role="alert">{error}</p>}
      {file && <div className="attached"><span><strong>{file.name}</strong> {size(file.size)}</span>
        <button className="quiet" onClick={() => setFile(undefined)}>Remove</button>
        {usable.length > 0 && <ul className="chips">{usable.slice(0, 6).map(t => <li key={t.id}><button className={t.where} onClick={() => go(t.id, [file])}>{t.name}</button></li>)}</ul>}</div>}
      <form onSubmit={e => { e.preventDefault(); ask(text) }}>
        <input ref={picker} type="file" hidden accept={ai ? '.pdf' : undefined} onChange={e => { attach([...e.target.files!]); e.target.value = '' }} />
        <button type="button" className="clip" onClick={() => picker.current!.click()} aria-label="Attach a file" title="Attach a file">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 11-8.500 8.500a5 5 0 0 1-7-7l9-9a3.400 3.400 0 0 1 4.800 4.800l-9 9a1.700 1.700 0 0 1-2.400-2.400l8.300-8.300" /></svg></button>
        <textarea rows={1} maxLength={1500} value={text} aria-label="Your message" placeholder={ai && file ? 'Ask about this PDF' : 'Type your question'} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(text) } }} />
        <button className="primary" disabled={busy || !text.trim()}>Send</button>
      </form>
      <small>Don't type passwords or ID numbers.</small>
    </div>
  </main>
}
