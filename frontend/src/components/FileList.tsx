import { useEffect, useState } from 'react'
import { ext, plural, size } from '../lib/files'
import type { PageRef } from '../engine/local'

export type Item = { key: number; file: File }

export function move<T>(list: T[], from: number, to: number) {
  if (to < 0 || to >= list.length || from === to) return list
  const copy = [...list]
  copy.splice(to, 0, ...copy.splice(from, 1))
  return copy
}

function useThumb(file: File) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let url = '', live = true
    const show = (b: Blob) => { if (live) setSrc(url = URL.createObjectURL(b)) }
    if (/^(jpe?g|png|webp)$/.test(ext(file.name))) show(file)
    else if (ext(file.name) === 'pdf') import('../engine/local').then(async l => {
      const doc = await l.view(file)
      show(await l.renderPage(doc, 1, { width: 320 }))
      doc.loadingTask.destroy()
    }).catch(() => {}) // the tool itself reports what is wrong when it runs
    return () => { live = false; URL.revokeObjectURL(url) }
  }, [file])
  return src
}

/** Dragging for a mouse, buttons for touch and keyboards. */
function useSort<T>(list: T[], set: (l: T[]) => void, on: boolean) {
  const [from, setFrom] = useState<number | null>(null)
  const [to, setTo] = useState<number | null>(null)
  return (i: number) => !on ? {} : {
    draggable: true,
    className: `${from === i ? 'held' : ''} ${to === i && from !== null && from !== i ? (from < i ? 'after' : 'before') : ''}`,
    onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); setFrom(i) },
    onDragOver: (e: React.DragEvent) => { if (from !== null) { e.preventDefault(); setTo(i) } },
    onDrop: (e: React.DragEvent) => { if (from !== null) { e.preventDefault(); set(move(list, from, i)) } setFrom(null); setTo(null) },
    onDragEnd: () => { setFrom(null); setTo(null) },
  }
}

const Btn = ({ label, d, ...p }: { label: string; d: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) =>
  <button type="button" className="mini" aria-label={label} title={label} {...p}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg></button>
const LEFT = 'm12 4-6 6 6 6', RIGHT = 'm8 4 6 6-6 6', BACK = 'M4.500 11.500a5.500 5.500 0 1 0 2-5.500L4 8m0-5v5h5', CROSS = 'm5 5 10 10M15 5 5 15', TURN = 'M15.500 11.500a5.500 5.500 0 1 1-2-5.500L16 8m0-5v5h-5'

export function Files({ items, sortable, set, locked, preview }: { items: Item[]; sortable: boolean; set(i: Item[]): void; locked: boolean; preview?(f: File): React.ReactNode }) {
  const drag = useSort(items, set, sortable && items.length > 1 && !locked && !preview)
  return <ol className={preview ? 'sheets large' : 'sheets'}>{items.map((it, i) => <li key={it.key} {...drag(i)}>
    {preview ? preview(it.file) : <Sheet file={it.file} />}
    <span className="name" title={it.file.name}>{it.file.name}</span><small>{size(it.file.size)}</small>
    <div className="acts">
      {sortable && items.length > 1 && <><Btn label={`Move ${it.file.name} earlier`} d={LEFT} disabled={locked || i === 0} onClick={() => set(move(items, i, i - 1))} />
        <Btn label={`Move ${it.file.name} later`} d={RIGHT} disabled={locked || i === items.length - 1} onClick={() => set(move(items, i, i + 1))} /></>}
      <Btn label={`Remove ${it.file.name}`} d={CROSS} disabled={locked} onClick={() => set(items.filter(x => x !== it))} />
    </div></li>)}</ol>
}

function Sheet({ file }: { file: File }) {
  const src = useThumb(file)
  return <div className="sheet">{src ? <img src={src} alt="" draggable={false} /> : <div className="blank"><b>{ext(file.name)}</b></div>}</div>
}

export function Pages({ file, pages, set, fail, locked, mode }: { mode?: boolean | 'delete' | 'turn'; file: File; pages: PageRef[]; set(p: PageRef[]): void; fail(m: string): void; locked: boolean }) {
  const [thumbs, setThumbs] = useState<string[]>([])
  const [total, setTotal] = useState(0)
  const drag = useSort(pages, set, !locked && mode === true)
  const all = (turn: number) => set(pages.map(p => ({ ...p, turn: (p.turn + turn) % 360 })))
  useEffect(() => {
    let live = true
    const urls: string[] = []
    set([])
    import('../engine/local').then(async l => {
      const doc = await l.view(file)
      if (live) { setTotal(doc.numPages); set(Array.from({ length: doc.numPages }, (_, index) => ({ index, turn: 0 }))) }
      for (let n = 1; live && n <= doc.numPages; n++) {
        const url = URL.createObjectURL(await l.renderPage(doc, n, { width: 280 }))
        if (!live) { URL.revokeObjectURL(url); break }
        urls.push(url)
        setThumbs([...urls])
      }
      doc.loadingTask.destroy()
    }).catch(e => live && fail(e.message))
    return () => { live = false; urls.forEach(URL.revokeObjectURL) }
  }, [file])
  const reset = () => set(Array.from({ length: total }, (_, index) => ({ index, turn: 0 })))
  if (!total) return null
  return <>
    <div className="tray sub"><p>Keeping {pages.length} of {plural(total, 'page')}</p>
      <span>{mode === 'turn' && <button className="quiet" disabled={locked} onClick={() => all(270)}>Turn all left</button>}
        {mode !== 'delete' && <button className="quiet" disabled={locked} onClick={() => all(90)}>{mode === 'turn' ? 'Turn all right' : 'Turn all'}</button>}
        <button className="quiet" disabled={locked} onClick={reset}>Start over</button></span></div>
    <ol className="sheets small">{pages.map((p, i) => <li key={p.index} {...drag(i)}>
      <div className="sheet">{thumbs[p.index] ? <img src={thumbs[p.index]} alt="" draggable={false} style={{ transform: `rotate(${p.turn}deg)${p.turn % 180 ? ' scale(.75)' : ''}` }} /> : <div className="blank" />}</div>
      <span className="name">Page {p.index + 1}</span>
      <div className="acts">
        {mode === true && <><Btn label={`Move page ${p.index + 1} earlier`} d={LEFT} disabled={locked || i === 0} onClick={() => set(move(pages, i, i - 1))} />
          <Btn label={`Move page ${p.index + 1} later`} d={RIGHT} disabled={locked || i === pages.length - 1} onClick={() => set(move(pages, i, i + 1))} /></>}
        {mode === 'turn' && <Btn label={`Turn page ${p.index + 1} left`} d={BACK} disabled={locked} onClick={() => set(pages.map(x => x === p ? { ...p, turn: (p.turn + 270) % 360 } : x))} />}
        {mode !== 'delete' && <Btn label={`Turn page ${p.index + 1}`} d={TURN} disabled={locked} onClick={() => set(pages.map(x => x === p ? { ...p, turn: (p.turn + 90) % 360 } : x))} />}
        {mode !== 'turn' && <Btn label={`Delete page ${p.index + 1}`} d={CROSS} disabled={locked} onClick={() => set(pages.filter(x => x !== p))} />}
      </div></li>)}</ol>
  </>
}
