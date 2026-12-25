// Edit and sign, fill forms, crop, flatten, bulk certificates and GST invoices. All in the browser.
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup, PDFTextField, PDFOptionList, StandardFonts, BlendMode, rgb, degrees, type PDFPage } from 'pdf-lib'
import { zipSync } from 'fflate'
import { stem, type Output } from '../lib/files'
import { open, pdfBlob, place, qpdf, seen, toBlob, view, type Progress } from './local'
import type { FormField, Item } from '../lib/items'

async function textPng(pdf: PDFDocument, text: string) {
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d')!
  const font = '500 96px "Anek Latin Variable", system-ui, sans-serif'
  g.font = font
  canvas.width = Math.min(8000, Math.ceil(g.measureText(text).width) + 8)
  canvas.height = 130
  g.font = font
  g.fillStyle = '#101a3d'
  g.textBaseline = 'middle'
  g.fillText(text, 4, 68)
  return pdf.embedPng(await (await toBlob(canvas, 'image/png')).arrayBuffer())
}

/** Item positions are fractions of the page as the reader sees it, measured from the top left. */
async function stamp(pdf: PDFDocument, page: PDFPage, it: Item, text = it.text ?? '') {
  const { width, height } = seen(page)
  const box = (w: number, h: number) => ({ ...place(page, it.x * width + w / 2, height - it.y * height - h / 2, w, h), width: w, height: h })
  if (it.kind === 'highlight') page.drawRectangle({ ...box(it.w * width, it.h * height), color: rgb(1, 0.86, 0.2), opacity: 0.55, blendMode: BlendMode.Multiply })
  else if (it.kind === 'box') page.drawRectangle({ ...box(it.w * width, it.h * height), borderColor: rgb(0.14, 0.25, 0.62), borderWidth: 1.5 })
  else if (it.kind === 'sign') page.drawImage(await pdf.embedPng(it.image!), box(it.w * width, it.h * height))
  else {
    const value = it.kind === 'tick' ? '✓' : text
    if (!value.trim()) return
    const img = await textPng(pdf, value)
    const h = it.h * height
    let w = (h * img.width) / img.height
    w = Math.min(w, width * (1 - it.x))
    page.drawImage(img, box(w, (w * img.height) / img.width))
  }
}

export async function editPdf(file: File, items: Item[], fills: Record<string, string | boolean>): Promise<Output[]> {
  const pdf = await open(file)
  if (Object.keys(fills).length) {
    const form = pdf.getForm()
    for (const [name, value] of Object.entries(fills)) {
      const field = form.getField(name)
      if (field instanceof PDFCheckBox) value ? field.check() : field.uncheck()
      else if (field instanceof PDFTextField) field.setText(String(value))
      else if (field instanceof PDFDropdown || field instanceof PDFRadioGroup || field instanceof PDFOptionList) value && field.select(String(value))
    }
    try { form.updateFieldAppearances(await pdf.embedFont(StandardFonts.Helvetica)) } catch {
      throw new Error('Form fields accept English letters and numbers only. For other scripts, place a text box instead.')
    }
  } else if (!items.length) throw new Error('Add something to the page, or fill in a field, first.')
  const pages = pdf.getPages()
  for (const it of items) await stamp(pdf, pages[it.page], it)
  return [{ name: `${stem(file.name)}-signed.pdf`, blob: pdfBlob(await pdf.save({ updateFieldAppearances: false })) }]
}

export async function formFields(file: File): Promise<FormField[]> {
  try {
    const form = (await PDFDocument.load(await file.arrayBuffer())).getForm()
    return form.getFields().flatMap((f): FormField[] => {
      const name = f.getName()
      if (f.isReadOnly()) return []
      if (f instanceof PDFTextField) return [{ name, type: 'text' as const, value: f.getText() ?? '' }]
      if (f instanceof PDFCheckBox) return [{ name, type: 'check' as const, value: f.isChecked() }]
      if (f instanceof PDFDropdown || f instanceof PDFRadioGroup || f instanceof PDFOptionList) return [{ name, type: 'choice' as const, value: '', options: f.getOptions() }]
      return []
    })
  } catch { return [] }
}

export async function crop(file: File, mm: number[]): Promise<Output[]> {
  if (mm.some(n => !(n >= 0))) throw new Error('Margins must be 0 or more.')
  if (mm.every(n => n === 0)) throw new Error('Enter how much to trim from at least one side.')
  const [top, right, bottom, left] = mm.map(n => (n * 72) / 25.4)
  const pdf = await open(file)
  for (const page of pdf.getPages()) {
    const r = ((page.getRotation().angle % 360) + 360) % 360
    // Turn "as seen" margins into the page's stored orientation.
    const sides = [top, right, bottom, left]
    const [t, rt, b, l] = sides.map((_, i) => sides[(i + r / 90) % 4])
    const c = page.getCropBox()
    if (c.width - l - rt < 36 || c.height - t - b < 36) throw new Error('Those margins would leave almost nothing. Use smaller numbers.')
    page.setCropBox(c.x + l, c.y + b, c.width - l - rt, c.height - t - b)
  }
  return [{ name: `${stem(file.name)}-cropped.pdf`, blob: pdfBlob(await pdf.save()), note: 'Trimmed areas are hidden, not erased.' }]
}

export async function flatten(file: File): Promise<Output[]> {
  ;(await view(file)).loadingTask.destroy()
  const blob = await qpdf(file, ['--generate-appearances', '--flatten-annotations=all', '--'])
  return [{ name: `${stem(file.name)}-flat.pdf`, blob }]
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell); cell = ''; rows.push([]) }
    else if (c !== '\r') cell += c
  }
  rows.at(-1)!.push(cell)
  const [head, ...body] = rows.filter(r => r.some(v => v.trim()))
  if (!head || !body.length) throw new Error('The CSV needs a header row and at least one row of data.')
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])))
}

export async function bulk(file: File, items: Item[], csv: string, say: Progress): Promise<Output[]> {
  if (!csv) throw new Error('Choose a CSV file of names first.')
  const rows = parseCsv(csv)
  if (rows.length > 500) throw new Error('Up to 500 rows at a time. Split your CSV.')
  const wanted = items.flatMap(i => [...(i.text ?? '').matchAll(/\{([^}]+)\}/g)].map(m => m[1]))
  if (!wanted.length) throw new Error('Place a text box containing a column name in braces, such as {name}.')
  const missing = wanted.find(w => !(w in rows[0]))
  if (missing) throw new Error(`The CSV has no column called "${missing}". It has: ${Object.keys(rows[0]).join(', ')}.`)
  const base = await (await open(file)).save()
  const out: Record<string, Uint8Array> = {}
  for (const [n, row] of rows.entries()) {
    say(`Making ${n + 1} of ${rows.length}`)
    const pdf = await PDFDocument.load(base)
    const pages = pdf.getPages()
    for (const it of items) await stamp(pdf, pages[it.page], it, (it.text ?? '').replace(/\{([^}]+)\}/g, (_, k) => row[k]))
    const label = Object.values(row)[0].replace(/[^\p{L}\p{N}\p{M} _-]/gu, '').trim().slice(0, 40)
    out[`${String(n + 1).padStart(3, '0')}${label ? '-' + label : ''}.pdf`] = await pdf.save()
  }
  return [{ name: `${stem(file.name)}-${rows.length}-copies.zip`, note: `${rows.length} PDFs.`,
    blob: new Blob([zipSync(out, { level: 0 }) as BlobPart], { type: 'application/zip' }) }]
}

export async function invoice(v: Record<string, string>): Promise<Output[]> {
  const gstin = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/
  const seller = v.sellerGstin.trim().toUpperCase(), buyer = v.buyerGstin.trim().toUpperCase()
  if (!gstin.test(seller)) throw new Error("Your GSTIN doesn't look right. It has 15 characters.")
  if (buyer && !gstin.test(buyer)) throw new Error("The buyer's GSTIN doesn't look right. Leave it empty if they have none.")
  for (const [k, label] of [['seller', 'your business'], ['buyer', 'the buyer'], ['number', 'the invoice number'], ['date', 'the date'], ['place', 'the place of supply']])
    if (!v[k].trim()) throw new Error(`Fill in ${label}.`)
  const lines = v.items.split('\n').filter(l => l.trim()).map((l, i) => {
    const p = l.split('|').map(s => s.trim())
    const [desc, hsn, qty, rate, gst] = p
    if (p.length !== 5 || !desc || !(+qty > 0) || !(+rate >= 0) || !(+gst >= 0 && +gst <= 100) || rate === '' || gst === '')
      throw new Error(`Item ${i + 1}: write it as description | HSN | quantity | rate | GST %.`)
    const taxable = Math.round(+qty * +rate * 100) / 100
    return { desc, hsn, qty: +qty, rate: +rate, gst: +gst, taxable, tax: Math.round(taxable * +gst) / 100 }
  })
  if (!lines.length) throw new Error('Add at least one item.')
  const local = v.supply === 'intra'
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  let page = pdf.addPage([595.28, 841.89]), y = 800
  const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const write = (t: string, x: number, o: { size?: number; b?: boolean; right?: boolean } = {}) => {
    const f = o.b ? bold : font, size = o.size ?? 9
    try { page.drawText(t, { x: o.right ? x - f.widthOfTextAtSize(t, size) : x, y, size, font: f }) } catch {
      throw new Error('Invoices currently accept English letters and numbers only. Write Rs. instead of the rupee sign.')
    }
  }
  const down = (d = 14) => { y -= d; if (y < 60) { page = pdf.addPage([595.28, 841.89]); y = 800 } }
  const wrap = (t: string, x: number, max: number) => {
    let line = ''
    for (const word of t.split(/\s+/)) {
      for (let w = word; w;) {
        const next = line ? `${line} ${w}` : w
        let fit = false
        try { fit = font.widthOfTextAtSize(next, 9) <= max } catch { fit = true }
        if (fit) { line = next; w = '' }
        else if (line) { write(line, x); down(12); line = '' }
        else { let n = w.length; while (n > 1 && font.widthOfTextAtSize(w.slice(0, n), 9) > max) n--; write(w.slice(0, n), x); down(12); w = w.slice(n) }
      }
    }
    if (line) write(line, x)
  }
  const rule = () => { page.drawLine({ start: { x: 40, y: y + 10 }, end: { x: 555, y: y + 10 }, thickness: 0.6 }); down(6) }
  write('TAX INVOICE', 40, { size: 18, b: true }); write(`No. ${v.number}`, 555, { right: true, b: true }); down(); write(`Date: ${v.date}`, 555, { right: true }); down(22)
  for (const [title, block, id] of [['From', v.seller, seller], ['Bill to', v.buyer, buyer]]) {
    write(title, 40, { b: true }); down()
    for (const l of block.split('\n').filter(Boolean)) { wrap(l, 40, 500); down(12) }
    if (id) { write(`GSTIN: ${id}`, 40); down(12) }
    down(8)
  }
  write(`Place of supply: ${v.place}`, 40); down(22)
  const cols = [['HSN/SAC', 250], ['Qty', 335], ['Rate', 400], ['GST %', 445], ['Taxable (Rs.)', 555]] as const
  write('Description', 40, { b: true }); cols.forEach(([t, x], i) => write(t, x, { b: true, right: i > 0 })); down(); rule()
  for (const l of lines) {
    if (y < 110) down(y)
    write(l.hsn, 250); write(String(l.qty), 335, { right: true }); write(money(l.rate), 400, { right: true }); write(String(l.gst), 445, { right: true }); write(money(l.taxable), 555, { right: true })
    wrap(l.desc, 40, 200); down(16)
  }
  rule()
  const taxable = lines.reduce((s, l) => s + l.taxable, 0), tax = lines.reduce((s, l) => s + l.tax, 0)
  const half = Math.round(tax * 50) / 100
  const totals = [['Taxable value', taxable], ...(local ? [['CGST', half], ['SGST/UTGST', half]] : [['IGST', tax]]), ['Total (Rs.)', taxable + (local ? half * 2 : tax)]] as [string, number][]
  if (y < 160) down(y)
  totals.forEach(([t, n], i) => { const b = i === totals.length - 1; write(t, 400, { b, right: true }); write(money(n), 555, { b, right: true }); down(16) })
  down(30); write('Authorised signatory', 555, { right: true })
  return [{ name: `invoice-${v.number.replace(/[^\w-]/g, '-')}.pdf`, blob: pdfBlob(await pdf.save()), note: 'Have your accountant check the format before using it.' }]
}
