// Everything in this file runs inside the browser. Nothing here makes an upload.
import { PDFDocument, StandardFonts, degrees, type PDFImage, type PDFPage, type PDFFont } from 'pdf-lib'
import * as pdfjs from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline'
import createQpdf from '@neslinesli93/qpdf-wasm'
import qpdfUrl from '@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'
import { zipSync } from 'fflate'
import { ext, stem, type Output } from '../lib/files'

// One worker, owned here. Otherwise closing one document also shuts the worker down for the next.
const worker = new pdfjs.PDFWorker({ port: new PdfWorker() as unknown as null })
const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', location.href).href

export type Progress = (text: string) => void
export type PageRef = { index: number; turn: number }

export const pdfBlob = (b: Uint8Array) => new Blob([b as BlobPart], { type: 'application/pdf' })

export async function open(file: File) {
  try {
    return await PDFDocument.load(await file.arrayBuffer())
  } catch (e) {
    throw new Error(/encrypted/i.test(String(e))
      ? `${file.name} has a password. Remove it with "Remove password" first.`
      : `${file.name} couldn't be read. It may be damaged, or not a PDF.`)
  }
}

export async function view(file: File, password?: string) {
  try {
    return await pdfjs.getDocument({
      worker, data: await file.arrayBuffer(), password, fontExtraProperties: true, cMapUrl: assets + 'cmaps/', cMapPacked: true,
      standardFontDataUrl: assets + 'standard_fonts/', wasmUrl: assets + 'wasm/',
    }).promise
  } catch (e) {
    throw new Error((e as Error).name === 'PasswordException'
      ? password === undefined ? `${file.name} has a password. Remove it with "Remove password" first.` : "That password doesn't open this file."
      : `${file.name} couldn't be read. It may be damaged, or not a PDF.`)
  }
}

export const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('This image is too large for the browser to save.'))), type, q))

export async function paint(doc: pdfjs.PDFDocumentProxy, n: number, fit: { width?: number; scale?: number }) {
  const page = await doc.getPage(n)
  const scale = fit.scale ?? fit.width! / page.getViewport({ scale: 1 }).width
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await page.render({ canvas, viewport }).promise
  page.cleanup()
  return canvas
}
export const renderPage = async (doc: pdfjs.PDFDocumentProxy, n: number, fit: { width?: number; scale?: number }, type = 'image/jpeg') =>
  toBlob(await paint(doc, n, fit), type, 0.9)

export async function merge(files: File[], say: Progress): Promise<Output[]> {
  const out = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    say(`Adding file ${i + 1} of ${files.length}`)
    const src = await open(f)
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p)
  }
  return [{ name: 'merged.pdf', blob: pdfBlob(await out.save()) }]
}

export async function arrange(file: File, pages: PageRef[], tag = 'pages'): Promise<Output[]> {
  if (!pages.length) throw new Error('Keep at least one page.')
  const src = await open(file)
  const out = await PDFDocument.create()
  const copied = await out.copyPages(src, pages.map(p => p.index))
  copied.forEach((p, i) => {
    p.setRotation(degrees((p.getRotation().angle + pages[i].turn) % 360))
    out.addPage(p)
  })
  return [{ name: `${stem(file.name)}-${tag}.pdf`, blob: pdfBlob(await out.save()) }]
}

export async function imagesToPdf(files: File[], paper: string, say: Progress): Promise<Output[]> {
  const out = await PDFDocument.create()
  for (const [i, f] of files.entries()) {
    say(`Adding image ${i + 1} of ${files.length}`)
    // Drawing through a canvas applies the camera's rotation tag and drops location data.
    const canvas = await draw(f, 4000)
    const png = ext(f.name) === 'png'
    if (!png) whiten(canvas)
    const bytes = await (await toBlob(canvas, png ? 'image/png' : 'image/jpeg', 0.92)).arrayBuffer()
    const img = png ? await out.embedPng(bytes) : await out.embedJpg(bytes)
    if (paper === 'fit') {
      const k = 72 / 150
      out.addPage([img.width * k, img.height * k]).drawImage(img, { x: 0, y: 0, width: img.width * k, height: img.height * k })
    } else {
      const [w, h] = img.width > img.height ? [841.89, 595.28] : [595.28, 841.89]
      const k = Math.min((w - 48) / img.width, (h - 48) / img.height)
      out.addPage([w, h]).drawImage(img, {
        x: (w - img.width * k) / 2, y: (h - img.height * k) / 2, width: img.width * k, height: img.height * k,
      })
    }
  }
  return [{ name: files.length === 1 ? `${stem(files[0].name)}.pdf` : 'images.pdf', blob: pdfBlob(await out.save()) }]
}

export async function pdfToImages(file: File, type: string, dpi: number, say: Progress): Promise<Output[]> {
  const doc = await view(file)
  const e = type.slice(6).replace('jpeg', 'jpg')
  const items: Record<string, Uint8Array> = {}
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      say(`Drawing page ${n} of ${doc.numPages}`)
      const blob = await renderPage(doc, n, { scale: dpi / 72 }, type)
      if (blob.type !== type) throw new Error("This browser can't save that format. Choose JPG or PNG.")
      const name = `${stem(file.name)}-${String(n).padStart(String(doc.numPages).length, '0')}.${e}`
      if (doc.numPages === 1) return [{ name, blob }]
      items[name] = new Uint8Array(await blob.arrayBuffer())
    }
  } finally {
    doc.loadingTask.destroy()
  }
  return [{ name: `${stem(file.name)}-images.zip`, blob: new Blob([zipSync(items, { level: 0 }) as BlobPart], { type: 'application/zip' }) }]
}

/** Place something by its centre, in the page as the reader sees it, whatever its stored rotation. */
export function place(page: PDFPage, cx: number, cy: number, w: number, h: number, tilt = 0) {
  const box = page.getCropBox()
  const r = ((page.getRotation().angle % 360) + 360) % 360
  const [px, py] = r === 90 ? [box.width - cy, cx] : r === 180 ? [box.width - cx, box.height - cy]
    : r === 270 ? [cy, box.height - cx] : [cx, cy]
  const a = ((r + tilt) * Math.PI) / 180
  return {
    x: box.x + px - (Math.cos(a) * w) / 2 + (Math.sin(a) * h) / 2,
    y: box.y + py - (Math.sin(a) * w) / 2 - (Math.cos(a) * h) / 2,
    rotate: degrees(r + tilt),
  }
}

export function seen(page: PDFPage) {
  const { width, height } = page.getCropBox()
  return page.getRotation().angle % 180 ? { width: height, height: width } : { width, height }
}

export async function watermark(file: File, text: string, strength: number, layout: string): Promise<Output[]> {
  if (!text.trim()) throw new Error('Type the watermark text first.')
  const pdf = await open(file)
  // Text is drawn by the browser, so Hindi, Telugu and every other script it can show will work.
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = '700 160px "Anek Latin Variable", system-ui, sans-serif'
  g.font = font
  canvas.width = Math.min(8000, Math.ceil(g.measureText(text).width) + 40)
  canvas.height = 240
  g.font = font
  g.fillStyle = '#33415c'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, canvas.width / 2, 124, canvas.width - 20)
  const img: PDFImage = await pdf.embedPng(await (await toBlob(canvas, 'image/png')).arrayBuffer())
  for (const page of pdf.getPages()) {
    const { width, height } = seen(page)
    const put = (cx: number, cy: number, w: number, tilt: number) => {
      const h = (w * img.height) / img.width
      page.drawImage(img, { ...place(page, cx, cy, w, h, tilt), width: w, height: h, opacity: strength / 100 })
    }
    if (layout === 'once') {
      put(width / 2, height / 2, Math.min(Math.hypot(width, height) * 0.7, img.width * 0.8), 45)
    } else {
      const w = Math.min(width / 3, img.width / 6)
      for (let y = height / 10, row = 0; y < height; y += height / 5, row++)
        for (let x = row % 2 ? 0 : width / 4; x <= width; x += width / 2) put(x, y, w, 30)
    }
  }
  return [{ name: `${stem(file.name)}-watermarked.pdf`, blob: pdfBlob(await pdf.save()) }]
}

export async function numberPages(file: File, format: string, position: string, start: number): Promise<Output[]> {
  if (!Number.isInteger(start) || start < 0) throw new Error('The first number must be 0 or higher.')
  const [edge, side] = position.split('-')
  const pdf = await open(file)
  const font: PDFFont = await pdf.embedFont(StandardFonts.Helvetica)
  const pages = pdf.getPages()
  pages.forEach((page, i) => {
    const n = start + i
    const text = format === 'of' ? `${n} of ${start + pages.length - 1}` : format === 'page' ? `Page ${n}` : `${n}`
    const { width, height } = seen(page)
    const w = font.widthOfTextAtSize(text, 10)
    const cx = side === 'left' ? 36 + w / 2 : side === 'right' ? width - 36 - w / 2 : width / 2
    page.drawText(text, { ...place(page, cx, edge === 'top' ? height - 26 : 26, w, 8), size: 10, font })
  })
  return [{ name: `${stem(file.name)}-numbered.pdf`, blob: pdfBlob(await pdf.save()) }]
}

export async function turnAll(file: File, turn: number): Promise<Output[]> {
  const pdf = await open(file)
  for (const p of pdf.getPages()) p.setRotation(degrees((p.getRotation().angle + turn) % 360))
  return [{ name: `${stem(file.name)}-rotated.pdf`, blob: pdfBlob(await pdf.save()) }]
}

let wasm: Promise<ArrayBuffer> | undefined
/** Fetched when a password tool opens, so the tool still works if you then go offline. */
export const loadQpdf = () => (wasm ??= fetch(qpdfUrl).then(r => r.arrayBuffer()).catch(e => { wasm = undefined; throw e }))

export async function qpdf(file: File, args: string[]) {
  // This build of qpdf always fetches its file, so hand it the copy already in memory.
  const local = URL.createObjectURL(new Blob([await loadQpdf()], { type: 'application/wasm' }))
  const options = { locateFile: () => local, noInitialRun: true, print: () => {}, printErr: () => {} }
  const mod = await createQpdf(options).finally(() => URL.revokeObjectURL(local))
  const fs = mod.FS as unknown as { writeFile(p: string, d: Uint8Array): void; readFile(p: string): Uint8Array }
  fs.writeFile('/in.pdf', new Uint8Array(await file.arrayBuffer()))
  const code = mod.callMain([...args, '/in.pdf', '/out.pdf'])
  if (code !== 0 && code !== 3) {
    throw new Error(`${file.name} couldn't be read. It may be damaged, or not a PDF.`)
  }
  return pdfBlob(fs.readFile('/out.pdf'))
}

export async function protect(file: File, pw: string, again: string): Promise<Output[]> {
  if (pw.length < 8) throw new Error('Use at least 8 characters.')
  if (pw !== again) throw new Error("The two passwords don't match.")
  const doc = await view(file) // gives a clear message if the file already has a password
  doc.loadingTask.destroy()
  const blob = await qpdf(file, ['--encrypt', `--user-password=${pw}`, `--owner-password=${pw}`, '--bits=256', '--'])
  return [{ name: `${stem(file.name)}-protected.pdf`, blob }]
}

export async function unlock(file: File, pw: string): Promise<Output[]> {
  const doc = await view(file, pw) // says so if the password is wrong
  doc.loadingTask.destroy()
  return [{ name: `${stem(file.name)}-unlocked.pdf`, blob: await qpdf(file, [`--password=${pw}`, '--decrypt']) }]
}

/** JPEG has no transparency, so put white behind it. */
export function whiten(c: HTMLCanvasElement) {
  const g = c.getContext('2d')!
  g.globalCompositeOperation = 'destination-over'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
}

export async function draw(file: File, longest: number) {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`${file.name} couldn't be read as an image.`)
  }
  const k = Math.min(1, longest / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * k)
  canvas.height = Math.round(bmp.height * k)
  const g = canvas.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas
}

export async function shrinkImages(files: File[], longest: number, quality: number, type: string, say: Progress): Promise<Output[]> {
  const outs: Output[] = []
  for (const [i, f] of files.entries()) {
    say(`Shrinking image ${i + 1} of ${files.length}`)
    const canvas = await draw(f, longest)
    if (type === 'image/jpeg') whiten(canvas)
    const blob = await toBlob(canvas, type, quality / 100)
    const e = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
    outs.push({ name: `${stem(f.name)}-small.${e}`, blob })
  }
  return outs
}
