// Application kit: photo, signature and certificates brought within a portal's limits. All in the browser.
import { PDFDocument } from 'pdf-lib'
import { ext, size, type Output } from '../lib/files'
import { pdfBlob, toBlob, view, type Progress } from './local'

export type Role = 'photo' | 'signature' | 'document'
export const fileKey = (f: File) => `${f.name}:${f.size}`
export const guessRole = (f: File): Role => ext(f.name) === 'pdf' ? 'document' : /sign/i.test(f.name) ? 'signature' : /photo|passport|selfie/i.test(f.name) ? 'photo' : 'document'

async function bitmap(file: File) {
  return createImageBitmap(file).catch(() => { throw new Error(`${file.name} couldn't be read as an image.`) })
}

/** JPEG readers skip comment blocks, so they can bring a small file up to a portal's minimum size. */
async function pad(blob: Blob, min: number) {
  if (blob.size >= min) return blob
  const parts: BlobPart[] = [blob.slice(0, 2)]
  for (let need = min - blob.size; need > 0;) {
    const n = Math.min(65533, Math.max(1, need - 4))
    parts.push(new Uint8Array([0xff, 0xfe, (n + 2) >> 8, (n + 2) & 255]), new Uint8Array(n).fill(32))
    need -= n + 4
  }
  return new Blob([...parts, blob.slice(2)], { type: 'image/jpeg' })
}

async function sized(file: File, name: string, w: number, h: number, maxKb: number, minKb: number, fit: string): Promise<Output> {
  if (!(w >= 20 && h >= 20 && w <= 4000 && h <= 4000 && maxKb >= 5)) throw new Error(`Check the ${name} size: width and height 20 to 4000 pixels, at least 5 KB.`)
  if (minKb > maxKb) throw new Error(`The smallest ${name} size is larger than the largest.`)
  const image = await bitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, w, h)
  g.imageSmoothingQuality = 'high'
  const scale = (fit === 'crop' ? Math.max : Math.min)(w / image.width, h / image.height)
  g.drawImage(image, (w - image.width * scale) / 2, (h - image.height * scale) / 2, image.width * scale, image.height * scale)
  image.close()
  let low = 0.1, high = 0.95, best: Blob | undefined
  for (let i = 0; i < 8; i++) {
    const q = i === 0 ? high : (low + high) / 2
    const blob = await toBlob(canvas, 'image/jpeg', q)
    if (blob.size <= maxKb * 1024) { best = blob; low = q; if (i === 0) break } else high = q
  }
  if (!best) throw new Error(`The ${name} can't get under ${maxKb} KB at ${w} × ${h} pixels. Raise the limit or lower the pixels.`)
  return { name: `${name}.jpg`, blob: await pad(best, minKb * 1024), note: `${w} × ${h} pixels. Check it before uploading.` }
}

async function bundle(files: File[], maxKb: number, say: Progress): Promise<Output> {
  const out = await PDFDocument.create()
  for (const f of files) {
    say(`Adding ${f.name}`)
    if (ext(f.name) === 'pdf') {
      const src = await PDFDocument.load(await f.arrayBuffer()).catch(() => { throw new Error(`${f.name} couldn't be read. If it has a password, remove it first.`) })
      for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p)
    } else {
      const image = await bitmap(f)
      const scale = Math.min(1, 2000 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const g = canvas.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.drawImage(image, 0, 0, canvas.width, canvas.height)
      image.close()
      const jpg = await out.embedJpg(await (await toBlob(canvas, 'image/jpeg', 0.85)).arrayBuffer())
      const fit = Math.min(595 / jpg.width, 842 / jpg.height)
      out.addPage([jpg.width * fit, jpg.height * fit]).drawImage(jpg, { x: 0, y: 0, width: jpg.width * fit, height: jpg.height * fit })
    }
  }
  const whole = await out.save()
  if (whole.length <= maxKb * 1024) return { name: 'documents.pdf', blob: pdfBlob(whole), note: 'Pages joined without loss.' }

  // Too big: redraw the pages as pictures, a little smaller each time, until they fit.
  const doc = await view(new File([whole as BlobPart], 'documents.pdf'))
  try {
    for (const [dpi, quality] of [[150, 0.75], [120, 0.65], [100, 0.55], [80, 0.45]]) {
      const small = await PDFDocument.create()
      for (let n = 1; n <= doc.numPages; n++) {
        say(`Shrinking page ${n} of ${doc.numPages}`)
        const page = await doc.getPage(n)
        const real = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(dpi / 72, 3000 / Math.max(real.width, real.height)) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        await page.render({ canvas, viewport }).promise
        const jpg = await small.embedJpg(await (await toBlob(canvas, 'image/jpeg', quality)).arrayBuffer())
        small.addPage([real.width, real.height]).drawImage(jpg, { x: 0, y: 0, width: real.width, height: real.height })
        page.cleanup()
      }
      const bytes = await small.save()
      if (bytes.length <= maxKb * 1024) return { name: 'documents.pdf', blob: pdfBlob(bytes), note: `Pages were shrunk to fit at about ${dpi} dpi. Check that the small print is readable.` }
    }
  } finally { doc.loadingTask.destroy() }
  throw new Error(`The documents can't get under ${size(maxKb * 1024)} and stay readable. Use fewer pages or a higher limit.`)
}

export async function kit(files: File[], roles: Record<string, string | boolean>, v: Record<string, string>, say: Progress): Promise<Output[]> {
  const of = (role: Role) => files.filter(f => (roles[fileKey(f)] ?? guessRole(f)) === role)
  const photo = of('photo'), sign = of('signature'), docs = of('document')
  if (photo.length > 1 || sign.length > 1) throw new Error('Choose only one photo and one signature.')
  if (photo.concat(sign).some(f => ext(f.name) === 'pdf')) throw new Error('The photo and signature must be images, not PDFs.')
  const out: Output[] = []
  if (photo[0]) out.push(await sized(photo[0], 'photo', +v.pw, +v.ph, +v.pmax, +v.pmin, v.fit))
  if (sign[0]) out.push(await sized(sign[0], 'signature', +v.sw, +v.sh, +v.smax, +v.smin, 'margin'))
  if (docs.length) out.push(await bundle(docs, +v.dmax, say))
  return out
}
