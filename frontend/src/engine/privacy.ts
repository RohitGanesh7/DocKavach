// Shows what a file gives away before you share it, and a clean, locked copy in one step. All in the browser.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream } from 'pdf-lib'
import { ext, plural, stem, type Output } from '../lib/files'
import { open, protect, type Progress } from './local'
import { clean } from './redact'
import { hasCameraData, isJpeg } from './jpeg'

const N = PDFName.of
type Found = [string, string]

/** The few EXIF fields that identify a person, place or device. */
function exif(b: Uint8Array): Found[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const le = v.getUint16(0) === 0x4949
  const u16 = (o: number) => v.getUint16(o, le), u32 = (o: number) => v.getUint32(o, le)
  const read = (at: number) => {
    const tags = new Map<number, number>()
    for (let i = 0, n = u16(at); i < n; i++) tags.set(u16(at + 2 + i * 12), at + 2 + i * 12)
    return tags
  }
  const text = (e?: number) => {
    if (e === undefined) return ''
    const n = u32(e + 4), at = n > 4 ? u32(e + 8) : e + 8
    return new TextDecoder().decode(b.slice(at, at + n)).replace(/\0.*$/s, '').trim()
  }
  const degrees = (e: number) => { const at = u32(e + 8); return [0, 1, 2].reduce((s, i) => s + u32(at + i * 8) / (u32(at + i * 8 + 4) || 1) / 60 ** i, 0) }
  const out: Found[] = []
  const main = read(u32(4)), more = main.has(0x8769) ? read(u32(main.get(0x8769)! + 8)) : new Map<number, number>()
  const add = (label: string, value: string) => { if (value) out.push([label, value]) }
  add('Camera or phone', [text(main.get(0x10f)), text(main.get(0x110))].filter(Boolean).join(' '))
  add('Software', text(main.get(0x131)))
  add('Taken on', text(more.get(0x9003)) || text(main.get(0x132)))
  add('Artist', text(main.get(0x13b)))
  add('Copyright', text(main.get(0x8298)))
  add('Serial number', text(more.get(0xa431)))
  if (main.has(0x8825)) {
    const gps = read(u32(main.get(0x8825)! + 8))
    if (gps.has(2) && gps.has(4)) add('Location', `${degrees(gps.get(2)!).toFixed(5)}° ${text(gps.get(1))}, ${degrees(gps.get(4)!).toFixed(5)}° ${text(gps.get(3))}`)
  }
  return out
}

/** Find the EXIF block, and note other hidden blocks, in a JPG, PNG or WebP. */
function inspectImage(b: Uint8Array): Found[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const name = (o: number, n = 4) => String.fromCharCode(...b.slice(o, o + n))
  const out: Found[] = []
  const block = (from: number, to: number) => {
    const part = b.slice(from, to)
    try { const f = exif(part); out.push(...(f.length ? f : [['Camera data', 'present'] as Found])) } catch { out.push(['Camera data', 'present, but not readable']) }
  }
  if (v.getUint16(0) === 0xffd8) {
    for (let o = 2; o + 4 < b.length && b[o] === 0xff && b[o + 1] !== 0xda;) {
      const n = v.getUint16(o + 2)
      if (b[o + 1] === 0xe1) name(o + 4) === 'Exif' ? block(o + 10, o + 2 + n) : out.push(['Hidden XML data', 'present'])
      if (b[o + 1] === 0xed) out.push(['Photo editor data', 'present'])
      if (b[o + 1] === 0xfe) out.push(['Comment', new TextDecoder().decode(b.slice(o + 4, o + 2 + n)).trim().slice(0, 200) || 'padding only'])
      o += 2 + n
    }
  } else if (name(1, 3) === 'PNG') {
    for (let o = 8; o + 8 < b.length;) {
      const n = v.getUint32(o), kind = name(o + 4)
      if (kind === 'eXIf') block(o + 8, o + 8 + n)
      if (kind === 'tEXt' || kind === 'iTXt' || kind === 'zTXt') out.push(['Hidden text', name(o + 8, Math.min(n, 60)).split('\0')[0]])
      o += 12 + n
    }
  } else if (name(0) === 'RIFF') {
    for (let o = 12; o + 8 < b.length;) {
      const n = v.getUint32(o + 4, true), kind = name(o)
      if (kind === 'EXIF') block(o + 8 + (name(o + 8) === 'Exif' ? 6 : 0), o + 8 + n)
      if (kind === 'XMP ') out.push(['Hidden XML data', 'present'])
      o += 8 + n + (n % 2)
    }
  }
  return out
}

const LABELS: Record<string, string> = { CreationDate: 'Created on', ModDate: 'Changed on', Creator: 'Made with', Producer: 'PDF software' }
const say1 = (o: unknown) => o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : ''
const day = (s: string) => { const m = /^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?/.exec(s); return m ? `${m[1]}-${m[2] ?? '01'}-${m[3] ?? '01'}${m[4] ? ` ${m[4]}:${m[5] ?? '00'}` : ''}` : s }

function inspectPdf(doc: PDFDocument): Found[] {
  const ctx = doc.context, out: Found[] = []
  const info = ctx.trailerInfo.Info && ctx.lookup(ctx.trailerInfo.Info)
  if (info instanceof PDFDict) for (const [k, raw] of info.entries()) {
    const value = say1(ctx.lookup(raw))
    if (value) out.push([LABELS[k.decodeText()] ?? k.decodeText(), day(value)])
  }
  let photos = 0, xml = 0, app = 0
  for (const [, o] of ctx.enumerateIndirectObjects()) {
    const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null
    if (!dict) continue
    if (dict.has(N('Metadata'))) {
      const m = dict.lookup(N('Metadata'))
      if (dict === doc.catalog && m instanceof PDFRawStream) {
        let x = ''
        try { x = new TextDecoder().decode(decodePDFRawStream(m).decode()) } catch { /* still counted below */ }
        const id = /DocumentID[>="']+([^<"']+)/.exec(x)?.[1]
        out.push(['Hidden XML data', id ? `present, with document ID ${id}` : 'present'])
      } else xml++
    }
    if (dict.has(N('PieceInfo'))) app++
    if (o instanceof PDFRawStream && isJpeg(dict.lookup(N('Filter'))) && hasCameraData(o.contents)) photos++
  }
  if (xml) out.push(['Hidden XML data inside parts of the file', String(xml)])
  if (app) out.push(['Editing app data', plural(app, 'place')])
  if (photos) out.push(['Photos that may still carry camera or location data', String(photos)])
  const authors = new Set<string>()
  let notes = 0, files = 0
  for (const page of doc.getPages()) {
    const list = page.node.lookup(N('Annots'))
    if (!(list instanceof PDFArray)) continue
    for (let i = 0; i < list.size(); i++) {
      const a = list.lookup(i)
      if (!(a instanceof PDFDict)) continue
      const kind = a.lookup(N('Subtype'))
      if (kind === N('Widget') || kind === N('Link') || kind === N('Popup')) continue
      if (kind === N('FileAttachment')) files++
      notes++
      const who = say1(a.lookup(N('T')))
      if (who) authors.add(who)
    }
  }
  if (authors.size) out.push(['Comment authors', [...authors].join(', ')])
  if (notes) out.push(['Comments and markings', `${notes} (these stay when you remove hidden details)`])
  const names = doc.catalog.lookup(N('Names'))
  if (files || (names instanceof PDFDict && names.has(N('EmbeddedFiles')))) out.push(['Attached files', 'present'])
  if (doc.catalog.has(N('AA')) || (names instanceof PDFDict && names.has(N('JavaScript')))) out.push(['Scripts', 'present'])
  return out
}

export async function check(files: File[], say: Progress): Promise<Output[]> {
  const out: Output[] = []
  for (const [i, f] of files.entries()) {
    say(`Checking file ${i + 1} of ${files.length}`)
    let found: Found[]
    if (ext(f.name) === 'pdf') {
      await open(f) // gives a clear message if the file can't be read
      found = inspectPdf(await PDFDocument.load(await f.arrayBuffer(), { updateMetadata: false }))
    } else {
      try { found = inspectImage(new Uint8Array(await f.arrayBuffer())) } catch { throw new Error(`${f.name} couldn't be read as an image.`) }
    }
    const text = found.length ? found.map(([k, v]) => `${k}: ${v}`).join('\n') : 'No hidden details were found.'
    out.push({ name: `${stem(f.name)}-privacy.txt`, text, note: `${f.name}: ${found.length ? plural(found.length, 'hidden detail') : 'nothing hidden'}.`,
      blob: new Blob([`${f.name}\n\n${text}\n`], { type: 'text/plain' }) })
  }
  return out
}

export async function shareSafely(file: File, pw: string, again: string, say: Progress): Promise<Output[]> {
  if (pw !== again) throw new Error("The two passwords don't match.")
  if (pw && pw.length < 8) throw new Error('Use at least 8 characters, or leave both password boxes empty.')
  const [cleaned] = await clean([file], say)
  const name = `${stem(file.name)}-to-share.pdf`
  if (!pw) return [{ ...cleaned, name, note: `${cleaned.note} No password was set.` }]
  say('Adding the password')
  const [locked] = await protect(new File([cleaned.blob], name), pw, again)
  return [{ name, blob: locked.blob, note: `${cleaned.note} Locked with your password. Send the password separately, not with the file.` }]
}
