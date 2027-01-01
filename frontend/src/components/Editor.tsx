import { useEffect, useRef, useState } from 'react'
import { head, type FormField, type Item, type Kind } from '../lib/items'
import type { Replaceable } from '../engine/text'

type Mode = 'edit' | 'annotate' | 'replace' | 'form' | 'bulk'
type Pick = Kind | 'pick'
const NAMES: Record<string, string> = { pick: 'Change a line', text: 'Text', tick: 'Tick', highlight: 'Highlight', box: 'Box', sign: 'Signature', cover: 'Cover', image: 'Picture', note: 'Note', ellipse: 'Circle', line: 'Line', arrow: 'Arrow', draw: 'Draw' }
const TOOLS: Record<Mode, Pick[]> = {
  edit: ['text', 'tick', 'highlight', 'box', 'sign'],
  annotate: ['highlight', 'draw', 'note', 'box', 'ellipse', 'line', 'arrow', 'text'],
  replace: ['pick', 'cover', 'text', 'image'],
  form: [], bulk: ['text'],
}
const SIZE: Partial<Record<Kind, [number, number]>> = { text: [0.3, 0.022], tick: [0.03, 0.025], highlight: [0.3, 0.022], box: [0.3, 0.08], sign: [0.25, 0.045], cover: [0.3, 0.025], image: [0.3, 0.2], note: [0.28, 0.016], ellipse: [0.25, 0.07], line: [0.3, 0], arrow: [0.3, 0] }
const DRAGGED: Pick[] = ['highlight', 'box', 'cover', 'ellipse', 'line', 'arrow', 'draw']
const PATHS: Pick[] = ['line', 'arrow', 'draw']
const COLOURS = [['#101a3d', 'Ink blue'], ['#000000', 'Black'], ['#c4161c', 'Red'], ['#0d7a34', 'Green']]
type Props = { file: File; items: Item[]; setItems(i: Item[]): void; mode: Mode; fills: Record<string, string | boolean>; setFills(f: Record<string, string | boolean>): void; locked: boolean; fail(m: string): void }
let nextId = 1

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))

/** A path item from points given as fractions of the page. */
function path(page: number, kind: Kind, points: number[][], color: string): Item {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys)
  return { id: nextId++, page, kind, color, x, y, w: Math.max(0.004, Math.max(...xs) - x), h: Math.max(0.004, Math.max(...ys) - y), pts: points.map(([a, b]) => [a - x, b - y]) }
}

export function Editor({ file, items, setItems, mode, fills, setFills, locked, fail }: Props) {
  const [pages, setPages] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [kind, setKind] = useState<Pick>(TOOLS[mode][0])
  const [color, setColor] = useState(COLOURS[mode === 'annotate' ? 2 : 0][0])
  const [selected, setSelected] = useState(0)
  const [signature, setSignature] = useState('')
  const [picture, setPicture] = useState('')
  const [fields, setFields] = useState<FormField[] | null>(null)
  const [lines, setLines] = useState<Replaceable[] | null>(null)
  const [draft, setDraft] = useState<number[][] | null>(null)
  const points = useRef<number[][] | null>(null)
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 1, h: 1 })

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
    if (mode === 'edit' || mode === 'form') import('../engine/edit').then(m => m.formFields(file)).then(f => live && setFields(f))
    return () => { live = false; urls.forEach(URL.revokeObjectURL) }
  }, [file])

  useEffect(() => {
    if (mode !== 'replace') return
    let live = true
    setLines(null)
    import('../engine/text').then(m => m.linesToReplace(file, page + 1)).then(l => live && setLines(l)).catch(() => live && setLines([]))
    return () => { live = false }
  }, [file, page])

  useEffect(() => {
    if (!sheet.current) return
    const watch = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }))
    watch.observe(sheet.current)
    return () => watch.disconnect()
  }, [!!pages[page]])

  const current = items.find(i => i.id === selected && i.page === page)
  const change = (patch: Partial<Item>) => setItems(items.map(i => (i.id === selected ? { ...i, ...patch } : i)))
  const push = (item: Item) => { setItems([...items, item]); setSelected(item.id) }

  const add = async (x: number, y: number) => {
    if (kind === 'pick') return
    if (kind === 'sign' && !signature) return fail('Make your signature first, then click the page.')
    if (kind === 'image' && !picture) return fail('Choose a picture first, then click the page.')
    if (kind === 'draw') return
    let [w, h] = SIZE[kind]!
    const image = kind === 'sign' ? signature : kind === 'image' ? picture : undefined
    if (image) { // keep the picture's own shape
      const img = new Image()
      img.src = image
      await img.decode()
      w = (h * img.width / img.height) * (box.h / box.w)
      if (w > 0.6) { h *= 0.6 / w; w = 0.6 }
    }
    x = clamp(x, 0, 1 - w); y = clamp(y - h / 2, 0, 1 - h)
    if (kind === 'line' || kind === 'arrow') return push(path(page, kind, [[x, y], [x + w, y]], color))
    push({ id: nextId++, page, kind, w, h, x, y, image, color,
      text: kind === 'text' ? (mode === 'bulk' ? '{name}' : 'Type here') : kind === 'note' ? 'Note' : undefined })
  }

  const replace = (line: Replaceable) => {
    // Match the paper and ink around the line, so the change blends in.
    const img = sheet.current!.querySelector('img')!
    const w = Math.max(1, Math.round(line.w * img.naturalWidth)), h = Math.max(1, Math.round(line.h * img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const g = canvas.getContext('2d', { willReadFrequently: true })!
    g.drawImage(img, line.x * img.naturalWidth, line.y * img.naturalHeight, w, h, 0, 0, w, h)
    const data = g.getImageData(0, 0, w, h).data
    const seen = new Map<number, number>()
    for (let i = 0; i < data.length; i += 4) {
      const c = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      seen.set(c, (seen.get(c) ?? 0) + 1)
    }
    const paper = [...seen].sort((a, b) => b[1] - a[1])[0][0]
    const far = (c: number) => Math.abs((c >> 16) - (paper >> 16)) + Math.abs(((c >> 8) & 255) - ((paper >> 8) & 255)) + Math.abs((c & 255) - (paper & 255))
    const ink = [...seen].filter(([c]) => far(c) > 120).sort((a, b) => far(b[0]) * Math.sqrt(b[1]) - far(a[0]) * Math.sqrt(a[1]))[0]?.[0] ?? 0x101a3d
    const hex = (c: number) => '#' + c.toString(16).padStart(6, '0')
    push({ id: nextId++, page, kind: 'replace', ...line, fill: hex(paper), color: hex(ink) })
  }

  const at = (e: React.PointerEvent) => {
    const b = sheet.current!.getBoundingClientRect()
    return [clamp((e.clientX - b.left) / b.width), clamp((e.clientY - b.top) / b.height)]
  }
  const finish = () => {
    const p = points.current
    points.current = null
    setDraft(null)
    if (!p || kind === 'pick') return
    const [a, b] = [p[0], p[p.length - 1]]
    if (kind === 'draw') { if (p.length > 1) push(path(page, 'draw', p, color)); return }
    if (Math.abs(a[0] - b[0]) < 0.01 && Math.abs(a[1] - b[1]) < 0.01) return void add(a[0], a[1])
    if (kind === 'line' || kind === 'arrow') return push(path(page, kind, [a, b], color))
    push({ id: nextId++, page, kind, color, x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) })
  }
  const move = (i: Item, x: number, y: number) =>
    setItems(items.map(o => o.id === i.id ? { ...o, x: clamp(x, 0, 0.99), y: clamp(y, 0, 0.99), ...(o.base === undefined ? {} : { base: o.base + clamp(y, 0, 0.99) - o.y }) } : o))

  const sized = current && ['text', 'tick', 'box', 'sign', 'image', 'highlight', 'cover', 'ellipse', 'note'].includes(current.kind)
  const wide = current && ['highlight', 'box', 'cover', 'ellipse', 'note'].includes(current.kind)
  const shown = items.filter(i => i.page === page)

  return <div className="editor">
    {mode === 'form' && fields?.length === 0 && <p className="hint">This PDF has no fillable fields. To type on top of it, use "Edit and sign".</p>}
    {fields && fields.length > 0 && <details open className="fields"><summary>This PDF has {fields.length} form fields</summary>
      {fields.map(f => <label key={f.name}>{f.name}
        {f.type === 'check' ? <input type="checkbox" disabled={locked} checked={Boolean(fills[f.name] ?? f.value)} onChange={e => setFills({ ...fills, [f.name]: e.target.checked })} />
          : f.type === 'choice' ? <select disabled={locked} value={String(fills[f.name] ?? '')} onChange={e => setFills({ ...fills, [f.name]: e.target.value })}><option value="">Choose</option>{f.options!.map(o => <option key={o}>{o}</option>)}</select>
          : <input disabled={locked} value={String(fills[f.name] ?? f.value)} onChange={e => setFills({ ...fills, [f.name]: e.target.value })} />}</label>)}
    </details>}
    {TOOLS[mode].length > 0 && <div className="toolbar" role="group" aria-label="What to add">
      {TOOLS[mode].map(k => <button key={k} type="button" disabled={locked} aria-pressed={kind === k} onClick={() => setKind(k)}>{NAMES[k]}</button>)}
      {mode === 'annotate' && <select aria-label="Colour" disabled={locked} value={color} onChange={e => { setColor(e.target.value); if (current) change({ color: e.target.value }) }}>
        {COLOURS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
      {kind !== 'pick' && kind !== 'draw' && <button type="button" disabled={locked} onClick={() => add(0.35, 0.5)}>Add to page</button>}
      {items.length > 0 && <button type="button" disabled={locked} onClick={() => setItems(items.slice(0, -1))}>Undo</button>}
    </div>}
    {kind === 'pick' && <p className="hint">{lines === null ? 'Finding the lines of text…' : lines.length ? 'Click a line on the page, then type the new words. The old text is covered, not erased from the file.' : 'No text was found on this page. If it is a scan, use Cover and Text.'}</p>}
    {kind === 'draw' && <p className="hint">Drag on the page to draw.</p>}
    {kind === 'sign' && <Signature set={setSignature} />}
    {kind === 'image' && <div className="pad"><label>Picture <input type="file" accept="image/png,image/jpeg,image/webp" disabled={locked}
      onChange={e => { const f = e.target.files![0]; if (f) toPng(f, false).then(setPicture, () => fail("That picture couldn't be read.")) }} /></label></div>}
    {current && <div className="inspect">
      {(current.kind === 'text' || current.kind === 'replace') && <label>{current.kind === 'replace' ? 'New text' : 'Text'}<input value={current.text} disabled={locked} onChange={e => change({ text: e.target.value })} /></label>}
      {current.kind === 'note' && <label>Note<textarea rows={2} value={current.text} disabled={locked} onChange={e => change({ text: e.target.value })} /></label>}
      {sized && <label>{current.kind === 'highlight' || wide && current.kind !== 'note' ? 'Height' : 'Size'}<input type="range" disabled={locked} min={current.kind === 'note' ? 0.01 : 0.012} max={['box', 'sign', 'image', 'cover', 'ellipse'].includes(current.kind) ? 0.6 : current.kind === 'note' ? 0.04 : 0.1} step={0.002} value={current.h}
        onChange={e => change({ h: +e.target.value, w: current.image ? (current.w / current.h) * +e.target.value : current.w })} /></label>}
      {current.kind === 'replace' && <label>Size<input type="range" disabled={locked} min={0.006} max={0.08} step={0.0005} value={current.size} onChange={e => change({ size: +e.target.value })} /></label>}
      {wide && <label>Width<input type="range" disabled={locked} min={0.02} max={1} step={0.005} value={current.w} onChange={e => change({ w: +e.target.value })} /></label>}
      <button type="button" className="quiet" disabled={locked} onClick={() => setItems(items.filter(i => i.id !== selected))}>{current.kind === 'replace' ? 'Put the old text back' : 'Delete'}</button>
    </div>}
    {total > 1 && mode !== 'bulk' && <div className="pager"><button type="button" className="quiet" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous page</button>
      <span>Page {page + 1} of {total}</span><button type="button" className="quiet" disabled={page >= total - 1} onClick={() => setPage(page + 1)}>Next page</button></div>}
    {pages[page] && <div className={DRAGGED.includes(kind) ? 'page drag' : 'page'} ref={sheet}
      onPointerDown={e => { if (locked || mode === 'form' || !(e.target as HTMLElement).matches('.page > img')) return; e.currentTarget.setPointerCapture(e.pointerId); points.current = [at(e)] }}
      onPointerMove={e => { const p = points.current; if (!p || !DRAGGED.includes(kind)) return; points.current = kind === 'draw' ? [...p, at(e)] : [p[0], at(e)]; setDraft(points.current) }}
      onPointerUp={e => { if (!points.current) return; if (DRAGGED.includes(kind)) finish(); else { points.current = null; const [x, y] = at(e); add(x, y) } }}>
      <img src={pages[page]} alt={`Page ${page + 1}`} draggable={false} style={mode === 'form' ? { cursor: 'default' } : undefined} />
      {kind === 'pick' && lines?.filter(l => !shown.some(i => i.kind === 'replace' && Math.abs(i.base! - l.base) < 0.004 && Math.abs(i.x - l.x) < 0.01))
        .map((l, n) => <button key={n} type="button" disabled={locked} className="line-pick" aria-label={`Change "${l.text}"`}
          style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${l.w * 100}%`, height: `${l.h * 100}%` }} onClick={() => replace(l)} />)}
      {shown.map(i => <button key={i.id} type="button" disabled={locked}
        className={`mark ${i.kind}${i.id === selected ? ' on' : ''}`} aria-label={`${NAMES[i.kind] ?? 'Changed line'} ${i.text ?? ''}. Arrow keys move it, Delete removes it.`}
        style={{ left: `${i.x * 100}%`, top: `${i.y * 100}%`, color: i.kind === 'note' ? undefined : i.color,
          ...(i.kind === 'note' ? { width: `${i.w * 100}%`, fontSize: i.h * box.h } : { height: `${i.h * 100}%`, fontSize: (i.kind === 'replace' ? i.size! * box.h : i.h * box.h * 0.74) }),
          ...(['text', 'tick', 'note'].includes(i.kind) ? {} : { width: `${i.w * 100}%` }),
          ...(i.kind === 'cover' || i.kind === 'replace' ? { background: i.fill ?? '#fff' } : {}),
          ...(i.kind === 'box' || i.kind === 'ellipse' ? { borderColor: i.color } : {}) }}
        onFocus={() => setSelected(i.id)}
        onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); setSelected(i.id); const [x, y] = at(e); drag.current = { id: i.id, dx: x - i.x, dy: y - i.y } }}
        onPointerMove={e => { const d = drag.current; if (d?.id !== i.id) return; const [x, y] = at(e); move(i, x - d.dx, y - d.dy) }}
        onPointerUp={e => { e.stopPropagation(); drag.current = null }}
        onKeyDown={e => {
          if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return setItems(items.filter(o => o.id !== i.id)) }
          const m = { ArrowLeft: [-0.005, 0], ArrowRight: [0.005, 0], ArrowUp: [0, -0.005], ArrowDown: [0, 0.005] }[e.key]
          if (m) { e.preventDefault(); move(i, i.x + m[0], i.y + m[1]) }
        }}>
        {i.kind === 'text' || i.kind === 'note' ? i.text : i.kind === 'tick' ? '✓' : i.kind === 'replace' ? <span style={{ top: `${((i.base! - i.y) * box.h) - i.size! * box.h * 0.8}px`, fontWeight: i.bold ? 700 : 400, fontFamily: i.font === 'serif' ? 'Times New Roman, serif' : i.font === 'mono' ? 'Courier New, monospace' : 'Arial, sans-serif' }}>{i.text}</span>
          : i.kind === 'sign' || i.kind === 'image' ? <img src={i.image} alt="" draggable={false} /> : i.pts ? <Path item={i} ratio={box.h / box.w} /> : null}
      </button>)}
      {draft && draft.length > 1 && (PATHS.includes(kind)
        ? <svg className="draft-line" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polyline points={(kind === 'draw' ? draft : [draft[0], draft[draft.length - 1]]).join(' ')} /></svg>
        : <i className="draft" style={{ left: `${Math.min(draft[0][0], draft[1][0]) * 100}%`, top: `${Math.min(draft[0][1], draft[1][1]) * 100}%`, width: `${Math.abs(draft[0][0] - draft[1][0]) * 100}%`, height: `${Math.abs(draft[0][1] - draft[1][1]) * 100}%` }} />)}
    </div>}
  </div>
}

/** Drawn in page units with square proportions, so arrow heads keep their shape. */
function Path({ item, ratio }: { item: Item; ratio: number }) {
  const pts = item.pts!.map(([x, y]) => [x * 1000, y * 1000 * ratio])
  const tip = item.kind === 'arrow' ? head(pts[0], pts[pts.length - 1], 18).map(p => `M${p} L${pts[pts.length - 1]}`).join(' ') : ''
  return <svg viewBox={`0 0 ${item.w * 1000} ${item.h * 1000 * ratio}`} preserveAspectRatio="none" aria-hidden="true">
    <polyline className="grab" points={pts.join(' ')} /><polyline points={pts.join(' ')} />{tip && <path d={tip} />}
  </svg>
}

/** A picture as PNG. For a signature, white paper becomes see-through and the empty border is cut off. */
async function toPng(file: File, signature: boolean) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * k)
  canvas.height = Math.round(bitmap.height * k)
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  if (!signature) return canvas.toDataURL('image/png')
  const data = g.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < data.data.length; i += 4) {
    const light = (data.data[i] + data.data[i + 1] + data.data[i + 2]) / 3
    if (light > 150) data.data[i + 3] = Math.max(0, data.data[i + 3] * (190 - light) / 40)
  }
  g.putImageData(data, 0, 0)
  return trim(canvas)
}

function trim(canvas: HTMLCanvasElement) {
  const { width, height } = canvas
  const d = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  let l = width, t = height, r = -1, b = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (d[(y * width + x) * 4 + 3] > 20) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y) }
  if (r < 0) return ''
  const out = document.createElement('canvas')
  out.width = r - l + 9
  out.height = b - t + 9
  out.getContext('2d')!.drawImage(canvas, l - 4, t - 4, out.width, out.height, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}

function typed(name: string) {
  if (!name.trim()) return ''
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = 'italic 110px "Segoe Script", "Snell Roundhand", "Brush Script MT", "Dancing Script", cursive'
  g.font = font
  canvas.width = Math.min(3000, Math.ceil(g.measureText(name).width) + 80)
  canvas.height = 220
  g.font = font
  g.fillStyle = '#101a3d'
  g.textBaseline = 'middle'
  g.fillText(name, 30, 110)
  return trim(canvas)
}

function Signature({ set }: { set(data: string): void }) {
  const [how, setHow] = useState<'draw' | 'type' | 'upload'>('draw')
  const [preview, setPreview] = useState('')
  const [name, setName] = useState('')
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const use = (data: string) => { set(data); setPreview(data) }
  const point = (e: React.PointerEvent) => {
    const b = ref.current!.getBoundingClientRect()
    return [((e.clientX - b.left) / b.width) * 500, ((e.clientY - b.top) / b.height) * 140] as const
  }
  return <div className="pad">
    <div className="toolbar" role="group" aria-label="How to make your signature">
      {([['draw', 'Draw it'], ['type', 'Type it'], ['upload', 'Upload a picture']] as const).map(([k, l]) =>
        <button key={k} type="button" aria-pressed={how === k} onClick={() => { setHow(k); use(''); setName('') }}>{l}</button>)}
    </div>
    {how === 'draw' && <div><canvas ref={ref} width={500} height={140} aria-label="Draw your signature here"
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; const g = ref.current!.getContext('2d')!; g.lineWidth = 3.5; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#101a3d'; g.beginPath(); g.moveTo(...point(e)) }}
      onPointerMove={e => { if (!drawing.current) return; const g = ref.current!.getContext('2d')!; g.lineTo(...point(e)); g.stroke() }}
      onPointerUp={() => { drawing.current = false; set(trim(ref.current!)) }} />
      <button type="button" className="quiet" onClick={() => { ref.current!.getContext('2d')!.clearRect(0, 0, 500, 140); set('') }}>Clear</button></div>}
    {how === 'type' && <div><input aria-label="Type your name" placeholder="Type your name" maxLength={60} value={name} onChange={e => { setName(e.target.value); use(typed(e.target.value)) }} /></div>}
    {how === 'upload' && <div><input type="file" aria-label="Picture of your signature" accept="image/png,image/jpeg,image/webp"
      onChange={e => { const f = e.target.files![0]; if (f) toPng(f, true).then(use, () => use('')) }} /><p className="hint">A photo of your signature on white paper works. The paper is made see-through.</p></div>}
    {how !== 'draw' && preview && <img src={preview} alt="Your signature" />}
  </div>
}
