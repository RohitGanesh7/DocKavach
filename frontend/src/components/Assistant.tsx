import { useEffect, useRef, useState } from 'react'
import { useAssistant } from '../engine/assistant'
import type { Health } from '../engine/server'
import { navigate } from '../lib/nav'

export function Assistant({ server }: { server: Health | null | undefined }) {
  const [open, setOpen] = useState(false)
  const { turns, setTurns, busy, ai, send } = useAssistant(server)
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const launch = useRef<HTMLButtonElement>(null)

  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [turns, busy])

  const close = () => { setOpen(false); setTimeout(() => launch.current?.focus()) }

  const submit = () => { if (text.trim() && !busy) { send(text); setText('') } }

  if (!open) return <button ref={launch} className="ask-button" onClick={() => setOpen(true)}>Ask a question</button>
  return <section className="chat" role="dialog" aria-label="Assistant" onKeyDown={e => { if (e.key === 'Escape') close() }}>
    <header><h2>Assistant</h2>
      <a className="quiet" href="/chat" onClick={close}>Full page</a>
      {turns.length > 0 && <button className="quiet" disabled={busy} onClick={() => setTurns([])}>Clear</button>}
      <button className="quiet" onClick={close}>Close</button></header>
    <p className="note">{ai ? "Your messages go to our server's AI and aren't stored. Don't type passwords or ID numbers. Answers can be wrong."
      : 'AI is off, so this only finds tools. It works on your device and sends nothing.'}</p>
    <div className="log" role="log" aria-live="polite">
      {turns.length === 0 && <p>{ai ? 'Ask me anything.' : 'What do you want to do with your file?'}</p>}
      {turns.map((t, i) => <div key={i} className={`turn ${t.role}`}><p>{t.content}</p>
        {t.tools && t.tools.length > 0 && <ul className="chips">{t.tools.map(x => <li key={x.id}><button className={x.where} onClick={() => { navigate(x.id); close() }}>{x.name}</button></li>)}</ul>}</div>)}
      {busy && <p className="status"><i className="spin" />Thinking</p>}
      <div ref={end} />
    </div>
    <form onSubmit={e => { e.preventDefault(); submit() }}>
      <textarea ref={input} rows={2} maxLength={4000} value={text} aria-label="Your question" placeholder="Type your question" onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
      <button className="primary" disabled={busy || !text.trim()}>Send</button>
    </form>
  </section>
}
