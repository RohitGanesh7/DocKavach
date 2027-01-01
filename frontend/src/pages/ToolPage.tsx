import { useEffect, useRef, useState } from 'react'
import { countDone } from '../lib/stats'
import { countTask } from '../lib/auth'
import { Control } from '../components/Control'
import { Corners } from '../components/Corners'
import { Dropzone } from '../components/Dropzone'
import { Editor } from '../components/Editor'
import { Files, Pages, type Item } from '../components/FileList'
import { Icon } from '../components/Icon'
import { Kit } from '../components/Kit'
import { Redactor } from '../components/Redactor'
import { Result } from '../components/Result'
import type { Item as Mark } from '../lib/items'
import { record } from '../lib/activity'
import { categoryOf, CATEGORIES, kinds } from '../lib/categories'
import { ext, fits, plural, size, type Output } from '../lib/files'
import type { Quad } from '../lib/quad'
import type { PageRef } from '../engine/local'
import { languageOptions, type Tool, type Values } from '../engine/registry'
import type { Health } from '../engine/server'

let next = 0
const wrap = (f: File[]): Item[] => f.map(file => ({ key: next++, file }))

export function ToolPage({ tool, initial, server, go }: { tool: Tool; initial: File[]; server: Health | null | undefined; go(id: string, f: File[]): void }) {
  const [items, setItems] = useState<Item[]>(() => (fits(tool, initial) ? wrap(initial) : []))
  const [values, setValues] = useState<Values>(() => Object.fromEntries((tool.fields ?? []).map(f => [f.key, f.value])))
  const [pages, setPages] = useState<PageRef[]>([])
  const [quads, setQuads] = useState(() => new Map<File, Quad>())
  const [marks, setMarks] = useState<Mark[]>([])
  const [fills, setFills] = useState<Record<string, string | boolean>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState<Output[]>([])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const abort = useRef<AbortController>(undefined)
  const result = useRef<HTMLHeadingElement>(null)

  useEffect(() => { tool.preload ? tool.preload() : tool.where === 'device' && void import('../engine/local') }, [tool])
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => { if (done.length) result.current?.focus() }, [done])

  const change = (f: () => void) => { setError(''); setDone([]); f() }
  const add = (list: File[]) => change(() => {
    const good = list.filter(f => tool.accept.includes(ext(f.name)))
    const limit = tool.where === 'server' && server ? server.maxMb : Infinity
    const small = good.filter(f => f.size <= limit * 1048576)
    if (good.length < list.length) setError(`This tool takes ${kinds(tool)} files. Other files were left out.`)
    else if (small.length < good.length) setError(`The server takes files up to ${limit} MB.`)
    if (small.length && tool.editor && tool.editor !== 'kit') { setMarks([]); setFills({}) }
    if (small.length) setItems(tool.many ? [...items, ...wrap(small)] : wrap(small.slice(0, 1)))
  })
  const run = async () => {
    const c = (abort.current = new AbortController())
    setError(''); setDone([]); setBusy('Starting')
    try {
      const out = await tool.run(items.map(i => i.file), values, { say: setBusy, signal: c.signal, pages, quads, items: marks, fills })
      if (!c.signal.aborted) { setDone(out); record(tool.id); countDone(tool.id); countTask(tool.id) }
    } catch (e) {
      if (!c.signal.aborted) setError(e instanceof Error ? e.message : String(e))
    }
    if (abort.current === c) setBusy('')
  }

  const fields = (tool.fields ?? []).filter(f => !f.when || f.when[1].includes(values[f.when[0]])).map(f => f.key === 'option' && tool.id === 'ocr' ? { ...f, options: languageOptions(server ?? null) } : f)
  const offline = tool.where === 'server' && (server === null || (!!tool.ai && server?.ai === false))
  const ready = tool.noFile || items.length > 0
  const short = !tool.noFile && items.length < (tool.min ?? 1)
  const long = items.length > (tool.max ?? Infinity)
  const before = items.reduce((n, i) => n + i.file.size, 0)

  const step = done.length ? 3 : ready ? 2 : 1
  const device = tool.where === 'device'
  const related = CATEGORIES.find(c => c.tools.includes(tool))?.tools.filter(t => t.id !== tool.id) ?? []
  const hidden = <input ref={input} type="file" hidden multiple={tool.many} accept={tool.accept.map(a => '.' + a).join()} onChange={e => { add([...e.target.files!]); e.target.value = '' }} />

  return <main className={`studio ${tool.where}`}>
    <header className="page-head">
      <Icon id={tool.id} />
      <div><p className="crumb"><a href="#/dashboard">Dashboard</a> / {categoryOf(tool)}</p><h1 tabIndex={-1}>{tool.name}</h1><p>{tool.blurb}</p></div>
      <ol className="steps" aria-label="Progress">{[tool.noFile ? 'Details' : 'Add file', tool.noFile ? 'Check' : 'Options', 'Download'].map((s, i) =>
        <li key={s} className={i + 1 < step ? 'past' : ''} aria-current={i + 1 === step ? 'step' : undefined}><b>{i + 1}</b>{s}</li>)}</ol>
    </header>

    <div className={ready ? 'bench' : 'bench start'}>
      <div className={over ? 'surface over' : 'surface'}
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
        onDrop={e => { if (e.dataTransfer.files.length && !busy) { e.preventDefault(); add([...e.dataTransfer.files]) } setOver(false) }}>
        {tool.noFile ? <div className="empty"><div className="blank" /><p>Fill in the details</p><small>Your invoice is made on this device.</small></div>
          : items.length === 0
          ? <Dropzone many={tool.many} accept={tool.accept} title={`Drop ${tool.many ? 'your files' : 'your file'} here`}
              note={`${kinds(tool)}${tool.where === 'server' && server ? `, up to ${server.maxMb} MB` : ''}`} onFiles={add} />
          : <>
            {hidden}
            <div className="tray"><p>{tool.pages ? items[0].file.name : `${plural(items.length, 'file')}, ${size(before)}`}</p>
              <button className="quiet" disabled={!!busy} onClick={() => input.current!.click()}>{tool.many ? 'Add more files' : 'Choose a different file'}</button></div>
            {tool.editor === 'kit' ? <Kit items={items} setItems={i => change(() => setItems(i))} roles={fills} setRoles={r => change(() => setFills(r))} locked={!!busy} />
              : tool.editor === 'redact' ? <Redactor key={items[0].key} file={items[0].file} items={marks} setItems={m => change(() => setMarks(m))} locked={!!busy} fail={setError} />
              : tool.editor ? <Editor key={items[0].key} file={items[0].file} mode={tool.editor} items={marks} setItems={m => change(() => setMarks(m))} fills={fills} setFills={f => change(() => setFills(f))} locked={!!busy} fail={setError} />
              : tool.pages
              ? <Pages key={items[0].key} mode={tool.pages} file={items[0].file} pages={pages} set={p => change(() => setPages(p))} fail={setError} locked={!!busy} />
              : <>
              {tool.tip && <p className="hint">{tool.tip}</p>}
              {tool.corners && <p className="hint">Drag the four dots on each photo to the corners of the paper.</p>}
              <Files items={items} sortable={!!tool.many && tool.sortable !== false} set={i => change(() => setItems(i))} locked={!!busy}
                preview={tool.corners ? f => <Corners file={f} quad={quads.get(f)} locked={!!busy} set={q => change(() => setQuads(m => new Map(m).set(f, q)))} /> : undefined} />
            </>}
          </>}
      </div>

      <aside>
        <div className="route">
          <span>Your file</span><i /><span>{device ? 'This browser' : 'Our server'}</span><i /><span>Your download</span>
          <p>{device
            ? 'This stays on your device. Nothing is uploaded.'
            : `This is sent to our server, kept in memory, and deleted once you collect it or after ${server?.keepMinutes ?? 15} minutes.`}</p>
        </div>
        {offline && <p className="notice">{server ? "AI isn't switched on for this server yet." : "The server isn't connected right now, so this tool can't run."} The on-device tools still work.</p>}
        {!ready && error && <p className="error" role="alert">{error}</p>}
        {ready && <form onSubmit={e => { e.preventDefault(); run() }}>
          {fields.length > 0 && <h2>Options</h2>}
          {fields.map(f => <Control key={f.key} f={f} value={values[f.key]} set={v => change(() => setValues({ ...values, [f.key]: v }))} />)}
          {items.length > 0 && short && <p className="hint">Add at least {tool.min} files.</p>}
          {long && <p className="hint">Keep only {tool.max} files.</p>}
          {(tool.noFile || !done.length) && <button className="primary" disabled={!!busy || short || long || offline || (tool.pages && !pages.length)}>{tool.action}</button>}
          {busy && tool.where === 'server' && <button type="button" className="quiet" onClick={() => { abort.current?.abort(); setBusy('') }}>Cancel</button>}
          <p className="status" role="status">{busy && <><i className="spin" />{busy}</>}</p>
          {error && <p className="error" role="alert">{error}</p>}
        </form>}
        {done.length > 0 && <Result outs={done} before={before} compare={['compress', 'shrink-images', 'target-size'].includes(tool.id)} head={result} tool={tool} go={go} />}
      </aside>
    </div>

    {related.length > 0 && <section className="related"><h2>Related tools</h2>
      <ul className="chips">{related.map(t => <li key={t.id}><button className={t.where} onClick={() => go(t.id, ready && fits(t, items.map(i => i.file)) ? items.map(i => i.file) : [])}>{t.name}</button></li>)}</ul></section>}
  </main>
}
