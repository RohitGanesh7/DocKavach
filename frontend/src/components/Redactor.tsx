import { useEffect, useRef, useState } from 'react'
import { findPrivate, KINDS, type Kind } from '../engine/redact'
import { ext, plural } from '../lib/files'
import type { Item } from '../lib/items'

type Props = { file: File; items: Item[]; setItems(i: Item[]): void; locked: boolean; fail(m: string): void }
let nextId = 1
const clamp = (n: number, max = 1) => Math.min(max, Math.max(0, n))

export function Redactor({ file, items, setItems, locked, fail }: Props) {
  const isPdf = ext(file.name) === 'pdf'
  const [pages, setPages] = useState<string[]>([])
  const [total, setTotal] = useState(1)
  const [page, setPage] = useState(0)
  const [kinds, setKinds] = useState<Kind[]>(['aadhaar', 'pan', 'phone', 'email', 'card'])
  const [status, setStatus] = useState('')
  const [draft, setDraft] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const start = useRef<[number, number] | null>(null)

  useEffect(() => {
    let live = true
    const urls: string[] = []
    const show = (b: Blob) => { const url = URL.createObjectURL(b); urls.push(url); if (live) setPages([...urls]) }
    if (!isPdf) show(file)
    else import('../engine/local').then(async l => {
      const doc = await l.view(file)
      if (live) setTotal(doc.numPages)
      for (let n = 1; live && n <= doc.numPages; n++) show(await l.renderPage(doc, n, { width: 1100 }))
      doc.loadingTask.destroy()
    }).catch(e => live && fail(e.message))
    return () => { live = false; urls.forEach(URL.revokeObjectURL) }
  }, [file])

  const find = async () => {
    setStatus('Looking')
    try {
      const { items: found, blank } = await findPrivate(file, kinds, setStatus)
      // Keep boxes drawn by hand; replace the ones from an earlier search.
      setItems([...items.filter(i => i.id < 100000), ...found])
      if (found.length) setPage(found[0].page)
      setStatus(`${found.length ? `Marked ${plural(found.length, 'area')}. Check each page.` : 'Nothing found. Draw the boxes yourself.'}${blank ? ` ${plural(blank, 'page')} had no readable text (a scan or photo), so mark ${blank === 1 ? 'it' : 'them'} by hand.` : ''}`)
    } catch (e) { setStatus(''); fail((e as Error).message) }
  }

  const at = (e: React.PointerEvent): [number, number] => {
    const b = e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX - b.left) / b.width), clamp((e.clientY - b.top) / b.height)]
  }
  const box = (a: [number, number], b: [number, number]) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })
  const add = (r: { x: number; y: number; w: number; h: number }) => setItems([...items, { id: nextId++, page, kind: 'box', ...r }])

  return <div className="redactor">
    {isPdf ? <fieldset disabled={locked || status === 'Looking'}>
      <legend>Find automatically</legend>
      {KINDS.map(k => <label key={k.id}><input type="checkbox" checked={kinds.includes(k.id)} onChange={e => setKinds(e.target.checked ? [...kinds, k.id] : kinds.filter(x => x !== k.id))} />
        <span>{k.name}{k.note && <small>{k.note}</small>}</span></label>)}
      <button type="button" className="find" disabled={!kinds.length} onClick={find}>Find and mark</button>
    </fieldset> : <p className="hint">Drag over anything to hide it. On an Aadhaar card, cover the QR code too, because it holds your details.</p>}
    <p className="status" role="status">{status}</p>
    <div className="toolbar">
      <button type="button" disabled={locked} onClick={() => add({ x: 0.35, y: 0.45, w: 0.3, h: 0.05 })}>Add a box</button>
      {items.length > 0 && <button type="button" disabled={locked} onClick={() => setItems([])}>Remove all boxes</button>}
      <span>{plural(items.length, 'area')} marked. Drag on the page to add more.</span>
    </div>
    {total > 1 && <div className="pager"><button type="button" className="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
      <span>Page {page + 1} of {total}</span><button type="button" className="quiet" disabled={page >= total - 1} onClick={() => setPage(page + 1)}>Next page</button></div>}
    {pages[page] && <div className="page draw"
      onPointerDown={e => { if (locked || (e.target as HTMLElement).closest('button')) return; e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }}
      onPointerMove={e => { if (start.current) setDraft(box(start.current, at(e))) }}
      onPointerUp={e => { if (!start.current) return; const r = box(start.current, at(e)); start.current = null; setDraft(null); if (r.w > 0.008 && r.h > 0.004) add(r) }}>
      <img src={pages[page]} alt={`Page ${page + 1}`} draggable={false} />
      {items.filter(i => i.page === page).map(i => <button key={i.id} type="button" disabled={locked} className="hide"
        aria-label="Hidden area. Delete removes it, arrow keys move it, Shift and arrows resize it."
        style={{ left: `${i.x * 100}%`, top: `${i.y * 100}%`, width: `${i.w * 100}%`, height: `${i.h * 100}%` }}
        onKeyDown={e => {
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return setItems(items.filter(o => o.id !== i.id)) }
          const m = { ArrowLeft: [-0.005, 0], ArrowRight: [0.005, 0], ArrowUp: [0, -0.005], ArrowDown: [0, 0.005] }[e.key]
          if (!m) return
          e.preventDefault()
          setItems(items.map(o => o.id !== i.id ? o : e.shiftKey ? { ...o, w: clamp(o.w + m[0]), h: clamp(o.h + m[1]) } : { ...o, x: clamp(o.x + m[0]), y: clamp(o.y + m[1]) }))
        }}>
        <span onClick={() => !locked && setItems(items.filter(o => o.id !== i.id))} title="Remove this box">×</span></button>)}
      {draft && <i className="hide" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />}
    </div>}
  </div>
}
