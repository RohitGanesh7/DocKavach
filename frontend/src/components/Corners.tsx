import { useEffect, useState } from 'react'
import { START, type Quad } from '../lib/quad'

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']

export function Corners({ file, quad, set, locked }: { file: File; quad: Quad | undefined; set(q: Quad): void; locked: boolean }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  const q = quad ?? START
  const put = (i: number, x: number, y: number) =>
    set(q.map((p, j) => (j === i ? [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] : p)) as Quad)
  return <div className="corners">
    <img src={src} alt={`Photo of ${file.name}`} draggable={false} />
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polygon points={q.map(p => p.join()).join(' ')} /></svg>
    {q.map(([x, y], i) => <button key={i} type="button" disabled={locked} aria-label={`${NAMES[i]} corner of ${file.name}. Use arrow keys to move.`}
      style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
      onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const box = e.currentTarget.parentElement!.getBoundingClientRect()
        put(i, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height)
      }}
      onKeyDown={e => {
        const step = e.shiftKey ? 0.05 : 0.005
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        if (move) { e.preventDefault(); put(i, x + move[0], y + move[1]) }
      }} />)}
  </div>
}
