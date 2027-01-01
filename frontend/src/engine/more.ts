// Split, resize to a target size, HEIC and camera scans. All of it runs in the browser.
import { PDFDocument } from 'pdf-lib'
import { zipSync } from 'fflate'
import { stem, size, type Output } from '../lib/files'
import { draw, open, pdfBlob, toBlob, whiten, type Progress } from './local'
import { isConvex, type Quad } from '../lib/quad'

/** "1-3, 5, 8-" becomes one list of page numbers (from 0) for each part. */
export function parseRanges(text: string, total: number) {
  const parts = text.split(/[,;]/).map(p => p.trim()).filter(Boolean)
  if (!parts.length) throw new Error('Write the pages to cut out, such as 1-3, 4, 5-8.')
  return parts.map(p => {
    const m = /^(\d+)(?:\s*(-|–|to)\s*(\d*))?$/.exec(p)
    const from = m ? +m[1] : 0, to = m ? (m[2] ? +(m[3] || total) : from) : 0
    if (!(from >= 1 && to >= from && to <= total)) throw new Error(`"${p}" isn't a page range in this PDF, which has ${total} page${total === 1 ? '' : 's'}.`)
    return Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i)
  })
}

export async function split(file: File, how: string, every: number, ranges: string, say: Progress): Promise<Output[]> {
  const src = await open(file)
  const total = src.getPageCount()
  let groups: number[][]
  if (how === 'ranges') groups = parseRanges(ranges, total)
  else {
    if (!Number.isInteger(every) || every < 1) throw new Error('Pages per file must be 1 or more.')
    if (every >= total) throw new Error(`This PDF has ${total} page${total === 1 ? '' : 's'}, so there is nothing to split. Choose a smaller number.`)
    groups = Array.from({ length: Math.ceil(total / every) }, (_, n) => Array.from({ length: Math.min(every, total - n * every) }, (_, i) => n * every + i))
  }
  const parts: Record<string, Uint8Array> = {}
  const width = String(groups.length).length
  for (const [n, index] of groups.entries()) {
    say(`Making part ${n + 1} of ${groups.length}`)
    const out = await PDFDocument.create()
    for (const p of await out.copyPages(src, index)) out.addPage(p)
    parts[`${stem(file.name)}-part-${String(n + 1).padStart(width, '0')}.pdf`] = await out.save()
  }
  if (groups.length === 1) return [{ name: `${stem(file.name)}-part.pdf`, blob: pdfBlob(Object.values(parts)[0]) }]
  return [{ name: `${stem(file.name)}-split.zip`, note: `${groups.length} files.`,
    blob: new Blob([zipSync(parts, { level: 0 }) as BlobPart], { type: 'application/zip' }) }]
}

/** Keep the most quality that fits. Only make the picture smaller when quality alone can't. */
export async function toTargetSize(files: File[], kb: number, say: Progress): Promise<Output[]> {
  if (!(kb >= 10)) throw new Error('Choose a size of at least 10 KB.')
  const limit = Math.floor(kb * 1024)
  const outs: Output[] = []
  for (const [i, f] of files.entries()) {
    say(`Resizing image ${i + 1} of ${files.length}`)
    let longest = 4000
    let best: Blob | undefined
    let dims = ''
    while (!best) {
      const canvas = await draw(f, longest)
      whiten(canvas)
      let low = 50, high = 95
      while (low <= high) {
        const q = (low + high) >> 1
        const blob = await toBlob(canvas, 'image/jpeg', q / 100)
        if (blob.size <= limit) { best = blob; dims = `${canvas.width} × ${canvas.height} px.`; low = q + 1 } else high = q - 1
      }
      const side = Math.max(canvas.width, canvas.height)
      if (!best && side <= 100) throw new Error(`${f.name} can't be made that small. Choose a larger size.`)
      longest = Math.round(side * 0.85)
    }
    outs.push({ name: `${stem(f.name)}-under-${kb}kb.jpg`, blob: best, note: dims })
  }
  return outs
}

// The decoder is large (libheif, LGPL-3.0), so it loads only when the HEIC tool opens.
export const loadHeif = () => import('libheif-js/wasm-bundle').then(m => m.default)

export async function heicToImages(files: File[], type: string, say: Progress): Promise<Output[]> {
  const libheif = await loadHeif()
  const outs: Output[] = []
  for (const [i, f] of files.entries()) {
    say(`Converting photo ${i + 1} of ${files.length}`)
    const images = new libheif.HeifDecoder().decode(new Uint8Array(await f.arrayBuffer()))
    if (!images.length) throw new Error(`${f.name} couldn't be read as a HEIC photo.`)
    const image = images[0]
    const canvas = document.createElement('canvas')
    canvas.width = image.get_width()
    canvas.height = image.get_height()
    const g = canvas.getContext('2d')!
    const data = g.createImageData(canvas.width, canvas.height)
    await new Promise<void>((ok, no) => image.display(data, d => (d ? ok() : no(new Error(`${f.name} couldn't be decoded.`)))))
    images.forEach(x => x.free())
    g.putImageData(data, 0, 0)
    if (type === 'image/jpeg') whiten(canvas)
    const blob = await toBlob(canvas, type, 0.92)
    outs.push({ name: `${stem(f.name)}.${type === 'image/png' ? 'png' : 'jpg'}`, blob, note: `Was ${size(f.size)}.` })
  }
  return outs
}

/** Solve for the mapping from the flat page back into the photo. */
function homography(w: number, h: number, q: [number, number][]) {
  const flat = [[0, 0], [w, 0], [w, h], [0, h]]
  const m = flat.flatMap(([x, y], i) => {
    const [u, v] = q[i]
    return [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]]
  })
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r
    ;[m[c], m[p]] = [m[p], m[c]]
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const k = m[r][c] / m[c][c]
      for (let j = c; j < 9; j++) m[r][j] -= k * m[c][j]
    }
  }
  return m.map((row, i) => row[8] / row[i])
}

function straighten(photo: HTMLCanvasElement, quad: Quad) {
  const { width: sw, height: sh } = photo
  const q = quad.map(([x, y]) => [x * (sw - 1), y * (sh - 1)] as [number, number])
  const length = (a: number, b: number) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1])
  let w = (length(0, 1) + length(3, 2)) / 2, h = (length(0, 3) + length(1, 2)) / 2
  const k = Math.min(1, 2200 / Math.max(w, h))
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k))
  const [a, b, c, d, e, f, g, i] = homography(w, h, q)
  const src = photo.getContext('2d')!.getImageData(0, 0, sw, sh).data
  const out = new ImageData(w, h)
  for (let y = 0, o = 0; y < h; y++) {
    for (let x = 0; x < w; x++, o += 4) {
      const z = g * (x + 0.5) + i * (y + 0.5) + 1
      const u = Math.min(sw - 1.001, Math.max(0, (a * (x + 0.5) + b * (y + 0.5) + c) / z))
      const v = Math.min(sh - 1.001, Math.max(0, (d * (x + 0.5) + e * (y + 0.5) + f) / z))
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, p = (y0 * sw + x0) * 4, n = p + sw * 4
      for (let ch = 0; ch < 3; ch++) {
        out.data[o + ch] = (src[p + ch] * (1 - fx) + src[p + 4 + ch] * fx) * (1 - fy) + (src[n + ch] * (1 - fx) + src[n + 4 + ch] * fx) * fy
      }
      out.data[o + 3] = 255
    }
  }
  return out
}

/** Even out shadows: estimate the paper's brightness around each point, then divide by it. */
function clean(img: ImageData, look: string) {
  if (look === 'photo') return
  const { width: w, height: h, data } = img
  const cell = Math.max(8, Math.round(Math.max(w, h) / 120))
  const cw = Math.ceil(w / cell), ch = Math.ceil(h / cell)
  const paper = new Float32Array(cw * ch)
  const luma = (o: number) => 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = ((y / cell) | 0) * cw + ((x / cell) | 0)
    paper[c] = Math.max(paper[c], luma((y * w + x) * 4))
  }
  const around = (from: Float32Array, pick: (v: number[]) => number) => from.map((_, c) => {
    const x = c % cw, y = (c / cw) | 0, v: number[] = []
    for (let j = Math.max(0, y - 2); j <= Math.min(ch - 1, y + 2); j++)
      for (let i = Math.max(0, x - 2); i <= Math.min(cw - 1, x + 2); i++) v.push(from[j * cw + i])
    return pick(v)
  })
  const bg = around(around(paper, v => Math.max(...v)), v => v.reduce((s, n) => s + n, 0) / v.length)
  for (let y = 0; y < h; y++) {
    const gy = Math.min(ch - 1, Math.max(0, y / cell - 0.5)), y0 = gy | 0, y1 = Math.min(ch - 1, y0 + 1), fy = gy - y0
    for (let x = 0; x < w; x++) {
      const gx = Math.min(cw - 1, Math.max(0, x / cell - 0.5)), x0 = gx | 0, x1 = Math.min(cw - 1, x0 + 1), fx = gx - x0
      const light = (bg[y0 * cw + x0] * (1 - fx) + bg[y0 * cw + x1] * fx) * (1 - fy) + (bg[y1 * cw + x0] * (1 - fx) + bg[y1 * cw + x1] * fx) * fy
      const o = (y * w + x) * 4, k = 255 / Math.max(40, light * 0.95)
      if (look === 'colour') { data[o] *= k; data[o + 1] *= k; data[o + 2] *= k; continue }
      let v = Math.min(255, luma(o) * k)
      if (look === 'bw') v = Math.min(255, Math.max(0, (v - 185) * 4 + 128))
      data[o] = data[o + 1] = data[o + 2] = v
    }
  }
}

export async function scan(files: File[], quads: Map<File, Quad>, look: string, say: Progress): Promise<Output[]> {
  const out = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    say(`Straightening page ${i + 1} of ${files.length}`)
    const quad = quads.get(f) ?? [[0, 0], [1, 0], [1, 1], [0, 1]] as Quad
    if (!isConvex(quad)) throw new Error(`The corners cross over on ${f.name}. Drag them back to the edges of the paper.`)
    const flat = straighten(await draw(f, 3200), quad)
    clean(flat, look)
    const canvas = document.createElement('canvas')
    canvas.width = flat.width; canvas.height = flat.height
    canvas.getContext('2d')!.putImageData(flat, 0, 0)
    const img = await out.embedJpg(await (await toBlob(canvas, 'image/jpeg', 0.88)).arrayBuffer())
    const w = canvas.width > canvas.height ? 841.89 : 595.28, h = (w * canvas.height) / canvas.width
    out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h })
  }
  return [{ name: 'scan.pdf', blob: pdfBlob(await out.save()) }]
}
