import { useEffect, useRef, useState } from 'react'
import type { FormField, Item } from '../lib/items'

const TOOLS = [['text', 'Text'], ['tick', 'Tick'], ['highlight', 'Highlight'], ['box', 'Box'], ['sign', 'Signature']] as const
const SIZE: Record<Item['kind'], [number, number]> = { text: [0.3, 0.022], tick: [0.03, 0.025], highlight: [0.3, 0.022], box: [0.3, 0.08], sign: [0.25, 0.07] }
type Props = { file: File; items: Item[]; setItems(i: Item[]): void; bulk: boolean; fills: Record<string, string | boolean>; setFills(f: Record<string, string | boolean>): void; locked: boolean; fail(m: string): void }
let nextId = 1

export function Editor({ file, items, setItems, bulk, fills, setFills, locked, fail }: Props) {
  const [pages, setPages] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [kind, setKind] = useState<Item['kind']>('text')
  const [selected, setSelected] = useState(0)
  const [signature, setSignature] = useState('')
  const [fields, setFields] = useState<FormField[]>([])
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    let live = true
    const urls: string[] = []
    import('../engine/local').then(async l => {
      const doc = await l.view(file)
      if (live) setTotal(doc.numPages)
      for (let n = 1; live && n <= doc.numPages; n++) {
        const url = URL.createObjectURL(await l.renderPage(doc, n, { width: 1100 }))
        urls.push(url)
        if (live) setPages([...urls])
      }
      doc.loadingTask.destroy()
    }).catch(e => live && fail(e.message))
    if (!bulk) import('../engine/edit').then(m => m.formFields(file)).then(f => live && setFields(f))
    return () => { live = false; urls.forEach(URL.revokeObjectURL) }
  }, [file])

  useEffect(() => {
    if (!sheet.current) return
    const watch = new ResizeObserver(([e]) => setHeight(e.contentRect.height))
    watch.observe(sheet.current)
    return () => watch.disconnect()
  }, [!!pages[page]])

  const current = items.find(i => i.id === selected && i.page === page)
  const change = (patch: Partial<Item>) => setItems(items.map(i => (i.id === selected ? { ...i, ...patch } : i)))
  const add = (x: number, y: number) => {
    if (kind === 'sign' && !signature) return fail('Draw your signature first, then click the page.')
    const [w, h] = SIZE[kind]
    const item: Item = { id: nextId++, page, kind, w, h, x: Math.min(1 - w, Math.max(0, x)), y: Math.min(1 - h, Math.max(0, y - h / 2)),
      text: kind === 'text' ? (bulk ? '{name}' : 'Type here') : undefined, image: kind === 'sign' ? signature : undefined }
    setItems([...items, item])
    setSelected(item.id)
  }
  const at = (e: React.PointerEvent) => {
    const b = sheet.current!.getBoundingClientRect()
    return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]
  }
  const clamp = (n: number) => Math.min(0.98, Math.max(0, n))

  return <div className="editor">
    {fields.length > 0 && <details open className="fields"><summary>This PDF has {fields.length} form fields</summary>
      {fields.map(f => <label key={f.name}>{f.name}
        {f.type === 'check' ? <input type="checkbox" disabled={locked} checked={Boolean(fills[f.name] ?? f.value)} onChange={e => setFills({ ...fills, [f.name]: e.target.checked })} />
          : f.type === 'choice' ? <select disabled={locked} value={String(fills[f.name] ?? '')} onChange={e => setFills({ ...fills, [f.name]: e.target.value })}><option value="">Choose</option>{f.options!.map(o => <option key={o}>{o}</option>)}</select>
          : <input disabled={locked} value={String(fills[f.name] ?? f.value)} onChange={e => setFills({ ...fills, [f.name]: e.target.value })} />}</label>)}
    </details>}
    <div className="toolbar" role="group" aria-label="What to add">
      {(bulk ? TOOLS.slice(0, 1) : TOOLS).map(([k, label]) => <button key={k} type="button" disabled={locked} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</button>)}
      <button type="button" disabled={locked} onClick={() => add(0.35, 0.5)}>Add to page</button>
    </div>
    {kind === 'sign' && <Pad set={setSignature} />}
    {current && <div className="inspect">
      {current.kind === 'text' && <label>Text<input value={current.text} disabled={locked} onChange={e => change({ text: e.target.value })} /></label>}
      <label>Size<input type="range" disabled={locked} min={0.012} max={current.kind === 'box' || current.kind === 'sign' ? 0.4 : 0.1} step={0.002} value={current.h}
        onChange={e => change({ h: +e.target.value, w: current.kind === 'sign' ? (current.w / current.h) * +e.target.value : current.w })} /></label>
      {(current.kind === 'highlight' || current.kind === 'box') && <label>Width<input type="range" disabled={locked} min={0.02} max={1} step={0.005} value={current.w} onChange={e => change({ w: +e.target.value })} /></label>}
      <button type="button" className="quiet" disabled={locked} onClick={() => setItems(items.filter(i => i.id !== selected))}>Delete</button>
    </div>}
    {total > 1 && !bulk && <div className="pager"><button type="button" className="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
      <span>Page {page + 1} of {total}</span><button type="button" className="quiet" disabled={page >= total - 1} onClick={() => setPage(page + 1)}>Next page</button></div>}
    {pages[page] && <div className="page" ref={sheet}>
      <img src={pages[page]} alt={`Page ${page + 1}`} draggable={false} onClick={e => { if (!locked) { const [x, y] = at(e as unknown as React.PointerEvent); add(x, y) } }} />
      {items.filter(i => i.page === page).map(i => <button key={i.id} type="button" disabled={locked}
        className={`mark ${i.kind}${i.id === selected ? ' on' : ''}`} aria-label={`${i.kind} ${i.text ?? ''}. Arrow keys move it, Delete removes it.`}
        style={{ left: `${i.x * 100}%`, top: `${i.y * 100}%`, height: `${i.h * 100}%`, fontSize: i.h * height * 0.74, ...(i.kind === 'text' || i.kind === 'tick' ? {} : { width: `${i.w * 100}%` }) }}
        onFocus={() => setSelected(i.id)}
        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setSelected(i.id); const [x, y] = at(e); drag.current = { id: i.id, dx: x - i.x, dy: y - i.y } }}
        onPointerMove={e => { const d = drag.current; if (d?.id !== i.id) return; const [x, y] = at(e); setItems(items.map(o => o.id === i.id ? { ...o, x: clamp(x - d.dx), y: clamp(y - d.dy) } : o)) }}
        onPointerUp={() => { drag.current = null }}
        onKeyDown={e => {
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return setItems(items.filter(o => o.id !== i.id)) }
          const m = { ArrowLeft: [-0.005, 0], ArrowRight: [0.005, 0], ArrowUp: [0, -0.005], ArrowDown: [0, 0.005] }[e.key]
          if (m) { e.preventDefault(); setItems(items.map(o => o.id === i.id ? { ...o, x: clamp(o.x + m[0]), y: clamp(o.y + m[1]) } : o)) }
        }}>
        {i.kind === 'text' ? i.text : i.kind === 'tick' ? '✓' : i.kind === 'sign' ? <img src={i.image} alt="" draggable={false} /> : null}
      </button>)}
    </div>}
  </div>
}

function Pad({ set }: { set(data: string): void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const point = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect()
    return [((e.clientX - b.left) / b.width) * 500, ((e.clientY - b.top) / b.height) * 140] as const
  }
  return <div className="pad"><canvas ref={ref} width={500} height={140} aria-label="Draw your signature here"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; const g = ref.current!.getContext('2d')!; g.lineWidth = 3.5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#101a3d'; g.beginPath(); g.moveTo(...point(e)) }}
    onPointerMove={e => { if (!drawing.current) return; const g = ref.current!.getContext('2d')!; g.lineTo(...point(e)); g.stroke() }}
    onPointerUp={() => { drawing.current = false; set(ref.current!.toDataURL('image/png')) }} />
    <button type="button" className="quiet" onClick={() => { ref.current!.getContext('2d')!.clearRect(0, 0, 500, 140); set('') }}>Clear</button></div>
}
