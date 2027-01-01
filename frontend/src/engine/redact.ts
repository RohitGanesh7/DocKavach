// True redaction and metadata cleaning. Everything here runs inside the browser.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream } from 'pdf-lib'
import { ext, plural, stem, type Output } from '../lib/files'
import type { Item } from '../lib/items'
import { pdfBlob, qpdf, toBlob, view, type Progress } from './local'
import { hasCameraData, isJpeg, withoutCameraData } from './jpeg'

export const KINDS = [
  { id: 'aadhaar', name: 'Aadhaar number', note: 'keeps the last 4 digits' },
  { id: 'pan', name: 'PAN', note: '' },
  { id: 'phone', name: 'Mobile number', note: '' },
  { id: 'email', name: 'Email address', note: '' },
  { id: 'card', name: 'Card number', note: 'keeps the last 4 digits' },
] as const
export type Kind = (typeof KINDS)[number]['id']

const PATTERNS: Record<Kind, RegExp> = {
  aadhaar: /(?<![\d][ -]?)[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![ -]?\d)/g,
  pan: /(?<![A-Z0-9])[A-Z]{3}[PCHABGJLFT][A-Z]\d{4}[A-Z](?![A-Z0-9])/gi,
  phone: /(?<![\d])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![ -]?\d)/g,
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  card: /(?<![\d][ -]?)(?:\d{4}[ -]?){3}\d{1,4}(?![ -]?\d)/g,
}

/** How many characters of a match to hide: the last four stay readable for Aadhaar and card numbers. */
function hidden(kind: Kind, text: string) {
  if (kind !== 'aadhaar' && kind !== 'card') return text.length
  let left = text.replace(/\D/g, '').length - 4, i = 0
  for (; i < text.length && left > 0; i++) if (/\d/.test(text[i])) left--
  while (/[ -]/.test(text[i] ?? '')) i++ // cover the gap too, up to the first digit that stays
  return i
}

type Run = { str: string; x: number; y: number; w: number; h: number; ux: number; uy: number }
let nextId = 100000

/** Look through the text of each page for private numbers and return boxes over them. */
export async function findPrivate(file: File, kinds: Kind[], say: Progress) {
  const doc = await view(file)
  const items: Item[] = []
  let blank = 0
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = '100px Arial, sans-serif'
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      say(`Reading page ${n} of ${doc.numPages}`)
      const page = await doc.getPage(n)
      const port = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      // Group pieces of text that share a baseline, so a number split into pieces is still found.
      const lines = new Map<string, Run[]>()
      for (const t of content.items) {
        if (!('str' in t) || !t.str.trim()) continue
        const [a, b, , d, x, y] = t.transform
        const len = Math.hypot(a, b) || 1, ux = a / len, uy = b / len
        const run = { str: t.str, x: x * ux + y * uy, y: y * ux - x * uy, w: t.width, h: t.height || Math.abs(d) || len, ux, uy }
        const key = `${Math.round(Math.atan2(uy, ux) * 100)}:${Math.round(run.y / 3)}`
        lines.set(key, [...(lines.get(key) ?? []), run])
      }
      if (!lines.size) blank++
      for (const runs of lines.values()) {
        runs.sort((p, q) => p.x - q.x)
        let text = ''
        const at: { from: number; to: number; run: Run }[] = []
        for (const run of runs) {
          const last = at[at.length - 1]
          if (last && run.x - last.to > run.h * 0.2) { text += ' '; at.push({ from: last.to, to: run.x, run }) }
          // Share the piece's width between its letters in proportion to a typical font.
          const scale = run.w / (measure.measureText(run.str).width || 1)
          let x = run.x
          for (const ch of run.str) {
            const w = measure.measureText(ch).width * scale
            for (let k = 0; k < ch.length; k++) at.push({ from: x, to: x + w, run })
            x += w
          }
          text += run.str
        }
        for (const kind of kinds) for (const m of text.matchAll(PATTERNS[kind])) {
          const count = hidden(kind, m[0])
          const chars = at.slice(m.index, m.index + count)
          const { ux, uy, y, h } = chars[0].run
          // Widths are estimates, so cover a little extra. A partial number stops short of the digits that stay.
          const x0 = chars[0].from - h * 0.25, x1 = chars[chars.length - 1].to + (count < m[0].length ? 0 : h * 0.25)
          const corners = [[x0, y - h * 0.25], [x1, y - h * 0.25], [x0, y + h], [x1, y + h]]
            .map(([p, q]) => port.convertToViewportPoint(p * ux - q * uy, p * uy + q * ux))
          const xs = corners.map(c => c[0] / port.width), ys = corners.map(c => c[1] / port.height)
          items.push({ id: nextId++, page: n - 1, kind: 'box', x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) })
        }
      }
      page.cleanup()
    }
  } finally { doc.loadingTask.destroy() }
  return { items, blank }
}

function blackOut(canvas: HTMLCanvasElement, boxes: Item[]) {
  const g = canvas.getContext('2d')!
  g.fillStyle = '#000'
  for (const b of boxes) g.fillRect(Math.floor(b.x * canvas.width), Math.floor(b.y * canvas.height), Math.ceil(b.w * canvas.width) + 1, Math.ceil(b.h * canvas.height) + 1)
}

async function picture(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} couldn't be read as an image.`) })
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
  bitmap.close()
  return canvas
}
const imageType = (f: File) => (ext(f.name) === 'png' ? 'image/png' : ext(f.name) === 'webp' ? 'image/webp' : 'image/jpeg')

/** Tiled words painted into the pixels, so they can't be lifted off like a layer. */
function mark(canvas: HTMLCanvasElement, text: string) {
  const g = canvas.getContext('2d')!
  const size = Math.max(14, canvas.width / 38)
  g.save()
  g.font = `600 ${size}px "Anek Latin Variable", sans-serif`
  g.fillStyle = 'rgba(154, 59, 18, 0.38)'
  g.translate(canvas.width / 2, canvas.height / 2)
  g.rotate(-Math.PI / 7)
  const step = g.measureText(text).width + size * 3, reach = Math.hypot(canvas.width, canvas.height) / 2
  for (let y = -reach, row = 0; y <= reach; y += size * 5, row++)
    for (let x = -reach - (row % 2) * step / 2; x <= reach; x += step) g.fillText(text, x, y)
  g.restore()
}

/**
 * Every page is rebuilt as a flat picture with the boxes painted into it, in a brand new document.
 * No text, layers, attachments or properties of the original are carried over.
 */
export async function redact(file: File, boxes: Item[], say: Progress, stamp = ''): Promise<Output[]> {
  if (!boxes.length && !stamp) throw new Error('Mark at least one area to remove.')
  const tag = stamp ? 'safe' : 'redacted'
  if (ext(file.name) !== 'pdf') {
    const canvas = await picture(file)
    blackOut(canvas, boxes)
    if (stamp) mark(canvas, stamp)
    return [{ name: `${stem(file.name)}-${tag}.${ext(file.name)}`, blob: await toBlob(canvas, imageType(file), 0.92), note: 'Open it and check every hidden area before you share it.' }]
  }
  const doc = await view(file)
  try {
    const out = await PDFDocument.create()
    for (let n = 1; n <= doc.numPages; n++) {
      say(`Rebuilding page ${n} of ${doc.numPages}`)
      const page = await doc.getPage(n)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(200 / 72, 4000 / Math.max(size.width, size.height)) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      blackOut(canvas, boxes.filter(b => b.page === n - 1))
      if (stamp) mark(canvas, stamp)
      const jpg = await out.embedJpg(await (await toBlob(canvas, 'image/jpeg', 0.9)).arrayBuffer())
      out.addPage([size.width, size.height]).drawImage(jpg, { x: 0, y: 0, width: size.width, height: size.height })
      canvas.width = canvas.height = 0
      page.cleanup()
    }
    return [{ name: `${stem(file.name)}-${tag}.pdf`, blob: pdfBlob(await out.save()), note: 'Pages are now pictures, so text can\'t be selected. Check every page before you share it.' }]
  } finally { doc.loadingTask.destroy() }
}

const N = PDFName.of

async function cleanPdf(file: File): Promise<Output> {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }).catch(e => {
    throw new Error(/encrypted/i.test(String(e)) ? `${file.name} has a password. Remove it with "Remove password" first.` : `${file.name} couldn't be read. It may be damaged, or not a PDF.`)
  })
  const ctx = doc.context, found = new Set<string>()
  const drop = (dict: PDFDict, key: string, label: string) => {
    const value = dict.get(N(key))
    if (!value) return
    if (value instanceof PDFRef) ctx.delete(value)
    dict.delete(N(key))
    found.add(label)
  }
  const info = ctx.trailerInfo.Info
  if (info) {
    const dict = ctx.lookup(info)
    if (dict instanceof PDFDict) for (const k of dict.keys()) found.add(k.decodeText().replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    if (info instanceof PDFRef) ctx.delete(info)
    ctx.trailerInfo.Info = undefined
  }
  for (const [ref, object] of ctx.enumerateIndirectObjects()) {
    // Photos placed in a PDF can carry their own camera and location block.
    if (object instanceof PDFRawStream && isJpeg(object.dict.lookup(N('Filter'))) && hasCameraData(object.contents)) {
      const bytes = withoutCameraData(object.contents)
      object.dict.set(N('Length'), PDFNumber.of(bytes.length))
      ctx.assign(ref, PDFRawStream.of(object.dict, bytes))
      found.add('camera data in photos')
    }
    const dict = object instanceof PDFStream ? object.dict : object instanceof PDFDict ? object : null
    if (!dict) continue
    drop(dict, 'Metadata', 'hidden XML data')
    drop(dict, 'PieceInfo', 'editing app data')
    drop(dict, 'LastModified', 'modified date')
  }
  for (const page of doc.getPages()) {
    const notes = page.node.lookup(N('Annots'))
    if (!(notes instanceof PDFArray)) continue
    for (let i = 0; i < notes.size(); i++) {
      const note = notes.lookup(i)
      if (!(note instanceof PDFDict) || note.get(N('Subtype')) === N('Widget')) continue // a form field's T is its name
      drop(note, 'T', 'comment author names')
      drop(note, 'M', 'comment dates')
      drop(note, 'CreationDate', 'comment dates')
      drop(note, 'FS', 'attached files')
    }
  }
  const names = doc.catalog.lookup(N('Names'))
  if (names instanceof PDFDict) {
    drop(names, 'EmbeddedFiles', 'attached files')
    drop(names, 'JavaScript', 'scripts')
  }
  drop(doc.catalog, 'AF', 'attached files')
  drop(doc.catalog, 'OpenAction', 'open action')
  drop(doc.catalog, 'AA', 'scripts')
  // qpdf rewrites the file and leaves out anything nothing points to any more.
  const edited = new File([(await doc.save({ updateFieldAppearances: false })) as BlobPart], file.name)
  const blob = await qpdf(edited, ['--'])
  return { name: `${stem(file.name)}-clean.pdf`, blob, note: found.size ? `Removed: ${[...found].join(', ')}.` : 'No hidden details were found.' }
}

export async function clean(files: File[], say: Progress): Promise<Output[]> {
  const out: Output[] = []
  for (const [i, file] of files.entries()) {
    say(`Cleaning ${plural(i + 1, 'file').split(' ')[0]} of ${files.length}`)
    if (ext(file.name) === 'pdf') out.push(await cleanPdf(file))
    // Redrawing a picture leaves behind the camera, location and date details.
    else out.push({ name: `${stem(file.name)}-clean.${ext(file.name)}`, blob: await toBlob(await picture(file), imageType(file), 0.95), note: 'Camera, location and date details removed.' })
  }
  return out
}

export async function safeId(file: File, boxes: Item[], to: string, purpose: string, say: Progress) {
  if (!to.trim() || !purpose.trim()) throw new Error('Write who the copy is for and why.')
  const day = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  return redact(file, boxes, say, `Shared with ${to.trim()} for ${purpose.trim()} only, ${day}`)
}
