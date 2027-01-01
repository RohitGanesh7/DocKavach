import type { Output } from '../lib/files'
import type { Quad } from '../lib/quad'
import type { Item } from '../lib/items'
import type { PageRef, Progress } from './local'
import { runOnServer, type Health } from './server'

export type Values = Record<string, string>
export type Field = {
  key: string; label: string; type: 'select' | 'text' | 'password' | 'number' | 'range' | 'textarea' | 'date' | 'csv'
  optional?: boolean; when?: [string, string[]]
  value: string; options?: [string, string][]; min?: number; max?: number; hint?: string
}
export type Context = { say: Progress; signal: AbortSignal; pages: PageRef[]; quads: Map<File, Quad>; items: Item[]; fills: Record<string, string | boolean> }
export type Tool = {
  id: string; name: string; blurb: string; action: string; where: 'device' | 'server'
  accept: string[]; many?: boolean; min?: number; max?: number; pages?: boolean | 'delete' | 'turn'; tip?: string; corners?: boolean; sortable?: boolean; editor?: 'edit' | 'annotate' | 'replace' | 'form' | 'bulk' | 'redact' | 'kit'; noFile?: boolean; ai?: boolean; group?: 'ai'; preload?: () => void
  fields?: Field[]; run(files: File[], v: Values, c: Context): Promise<Output[]>
}

const PDF = ['pdf'], IMG = ['jpg', 'jpeg', 'png', 'webp']
const local = () => import('./local')
const more = () => import('./more')
const editing = () => import('./edit')
const redacting = () => import('./redact')
const kitting = () => import('./kit')
const texting = () => import('./text')
const privacy = () => import('./privacy')
const unlockable = () => local().then(l => l.loadQpdf()).catch(() => {})
const warm = () => editing().catch(() => {})

export const TOOLS: Tool[] = [
  { id: 'merge', name: 'Merge PDFs', blurb: 'Join several files into one', action: 'Merge files', where: 'device', accept: PDF, many: true, min: 2,
    run: async (f, _, c) => (await local()).merge(f, c.say) },
  { id: 'pages', name: 'Sort pages', blurb: 'Reorder, turn, split out or delete', action: 'Save pages', where: 'device', accept: PDF, pages: true,
    run: async (f, _, c) => (await local()).arrange(f[0], c.pages) },
  { id: 'images-to-pdf', name: 'Images to PDF', blurb: 'JPG, PNG and WebP into one PDF', action: 'Create PDF', where: 'device', accept: IMG, many: true,
    fields: [{ key: 'paper', label: 'Page size', type: 'select', value: 'a4', options: [['a4', 'A4 with a margin'], ['fit', 'Same shape as the image']] }],
    run: async (f, v, c) => (await local()).imagesToPdf(f, v.paper, c.say) },
  { id: 'pdf-to-images', name: 'PDF to images', blurb: 'Save every page as JPG, PNG or WebP', action: 'Save images', where: 'device', accept: PDF,
    fields: [
      { key: 'type', label: 'Format', type: 'select', value: 'image/jpeg', options: [['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']] },
      { key: 'dpi', label: 'Quality', type: 'select', value: '150', options: [['96', 'Screen'], ['150', 'Good'], ['300', 'Print']] }],
    run: async (f, v, c) => (await local()).pdfToImages(f[0], v.type, +v.dpi, c.say) },
  { id: 'protect', name: 'Add password', blurb: 'Lock a PDF with AES-256', action: 'Lock PDF', where: 'device', accept: PDF,
    preload: () => local().then(l => l.loadQpdf()).catch(() => {}),
    fields: [
      { key: 'pw', label: 'Password', type: 'password', value: '', hint: "At least 8 characters. It can't be recovered if you lose it." },
      { key: 'again', label: 'Repeat password', type: 'password', value: '' }],
    run: async (f, v) => (await local()).protect(f[0], v.pw, v.again) },
  { id: 'unlock', name: 'Remove password', blurb: 'For files you can already open', action: 'Unlock PDF', where: 'device', accept: PDF,
    preload: () => local().then(l => l.loadQpdf()).catch(() => {}),
    fields: [{ key: 'pw', label: 'Current password', type: 'password', value: '' }],
    run: async (f, v) => (await local()).unlock(f[0], v.pw) },
  { id: 'watermark', name: 'Watermark', blurb: 'Stamp text in any language', action: 'Add watermark', where: 'device', accept: PDF,
    fields: [
      { key: 'text', label: 'Text', type: 'text', value: 'Confidential' },
      { key: 'layout', label: 'Layout', type: 'select', value: 'once', options: [['once', 'Once, across the page'], ['tile', 'Repeated']] },
      { key: 'strength', label: 'Strength', type: 'range', value: '20', min: 5, max: 60 }],
    run: async (f, v) => (await local()).watermark(f[0], v.text, +v.strength, v.layout) },
  { id: 'numbers', name: 'Page numbers', blurb: 'Number pages at the top or bottom', action: 'Add numbers', where: 'device', accept: PDF,
    fields: [
      { key: 'format', label: 'Style', type: 'select', value: 'plain', options: [['plain', '1'], ['page', 'Page 1'], ['of', '1 of 12']] },
      { key: 'side', label: 'Position', type: 'select', value: 'bottom-center', options: [['bottom-left', 'Bottom left'], ['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['top-left', 'Top left'], ['top-center', 'Top centre'], ['top-right', 'Top right']] },
      { key: 'start', label: 'First number', type: 'number', value: '1', min: 0 }],
    run: async (f, v) => (await local()).numberPages(f[0], v.format, v.side, +v.start) },
  { id: 'shrink-images', sortable: false, name: 'Shrink images', blurb: 'Smaller files, location data removed', action: 'Shrink images', where: 'device', accept: IMG, many: true,
    fields: [
      { key: 'longest', label: 'Longest side', type: 'select', value: '1920', options: [['1280', '1280 px'], ['1920', '1920 px'], ['3000', '3000 px']] },
      { key: 'type', label: 'Format', type: 'select', value: 'image/jpeg', options: [['image/jpeg', 'JPG'], ['image/webp', 'WebP']] },
      { key: 'quality', label: 'Quality', type: 'range', value: '78', min: 40, max: 95 }],
    run: async (f, v, c) => (await local()).shrinkImages(f, +v.longest, +v.quality, v.type, c.say) },
  { id: 'split', preload: () => more().catch(() => {}), name: 'Split PDF', blurb: 'Cut by page ranges or every few pages', action: 'Split PDF', where: 'device', accept: PDF,
    fields: [
      { key: 'how', label: 'How to split', type: 'select', value: 'every', options: [['every', 'Every few pages'], ['ranges', 'By page ranges']] },
      { key: 'every', label: 'Pages in each file', type: 'number', value: '1', min: 1, when: ['how', ['every']] },
      { key: 'ranges', label: 'Page ranges', type: 'text', value: '', hint: 'For example 1-3, 4, 5-. Each range becomes one file.', when: ['how', ['ranges']] }],
    run: async (f, v, c) => (await more()).split(f[0], v.how, +v.every, v.ranges, c.say) },
  { id: 'scan', preload: () => more().catch(() => {}), name: 'Scan to PDF', blurb: 'Straighten and clean up photos of paper', action: 'Create scan', where: 'device', accept: IMG, many: true, corners: true,
    fields: [{ key: 'look', label: 'Look', type: 'select', value: 'colour', options: [['colour', 'Colour, shadows removed'], ['gray', 'Greyscale'], ['bw', 'Black and white'], ['photo', 'Leave colours as they are']] }],
    run: async (f, v, c) => (await more()).scan(f, c.quads, v.look, c.say) },
  { id: 'heic', preload: () => more().then(m => m.loadHeif()).catch(() => {}), name: 'HEIC to JPG', blurb: 'Make iPhone photos work anywhere', action: 'Convert photos', where: 'device', accept: ['heic', 'heif'], many: true, sortable: false,
    fields: [{ key: 'type', label: 'Format', type: 'select', value: 'image/jpeg', options: [['image/jpeg', 'JPG'], ['image/png', 'PNG']] }],
    run: async (f, v, c) => (await more()).heicToImages(f, v.type, c.say) },
  { id: 'target-size', preload: () => more().catch(() => {}), name: 'Resize to a file size', blurb: 'Get a photo under a portal\'s limit', action: 'Resize images', where: 'device', accept: IMG, many: true, sortable: false,
    fields: [{ key: 'kb', label: 'Largest size in KB', type: 'number', value: '200', min: 10 }],
    run: async (f, v, c) => (await more()).toTargetSize(f, +v.kb, c.say) },
  { id: 'edit', name: 'Edit and sign', blurb: 'Sign, fill forms, add text and ticks', action: 'Save PDF', where: 'device', accept: PDF, editor: 'edit', preload: warm,
    run: async (f, _, c) => (await editing()).editPdf(f[0], c.items, c.fills) },
  { id: 'safe-id', name: 'Safe ID copy', blurb: 'Mask numbers and stamp who the copy is for', action: 'Make safe copy', where: 'device', accept: ['pdf', ...IMG], editor: 'redact',
    preload: () => { redacting().catch(() => {}); local() },
    fields: [
      { key: 'to', label: 'Who is it for?', type: 'text', value: '', hint: 'For example, ABC Bank' },
      { key: 'purpose', label: 'What is it for?', type: 'text', value: '', hint: "For example, KYC. Today's date is added for you." }],
    run: async (f, v, c) => (await redacting()).safeId(f[0], c.items, v.to, v.purpose, c.say) },
  { id: 'kit', name: 'Application kit', blurb: 'Photo, signature and certificates within portal limits', action: 'Prepare my files', where: 'device', accept: ['pdf', ...IMG], many: true, sortable: false, editor: 'kit',
    preload: () => { kitting().catch(() => {}); local() },
    fields: [
      { key: 'pw', label: 'Photo width, pixels', type: 'number', value: '200', min: 20, hint: 'These are starting values. Copy the real limits from your application notice.' },
      { key: 'ph', label: 'Photo height, pixels', type: 'number', value: '230', min: 20 },
      { key: 'pmin', label: 'Photo smallest size, KB', type: 'number', value: '0', min: 0 },
      { key: 'pmax', label: 'Photo largest size, KB', type: 'number', value: '50', min: 5 },
      { key: 'fit', label: 'If the photo has a different shape', type: 'select', value: 'margin', options: [['margin', 'Add a white margin'], ['crop', 'Crop to fill']] },
      { key: 'sw', label: 'Signature width, pixels', type: 'number', value: '140', min: 20 },
      { key: 'sh', label: 'Signature height, pixels', type: 'number', value: '60', min: 20 },
      { key: 'smin', label: 'Signature smallest size, KB', type: 'number', value: '0', min: 0 },
      { key: 'smax', label: 'Signature largest size, KB', type: 'number', value: '20', min: 5 },
      { key: 'dmax', label: 'Documents PDF largest size, KB', type: 'number', value: '500', min: 20 }],
    run: async (f, v, c) => (await kitting()).kit(f, c.fills, v, c.say) },
  { id: 'delete-pages', name: 'Delete pages', blurb: "Remove the pages you don't need", action: 'Save without them', where: 'device', accept: PDF, pages: 'delete',
    run: async (f, _, c) => (await local()).arrange(f[0], c.pages, 'trimmed') },
  { id: 'rotate', name: 'Rotate PDF', blurb: 'Turn pages left or right', action: 'Save PDF', where: 'device', accept: PDF, pages: 'turn',
    run: async (f, _, c) => (await local()).arrange(f[0], c.pages, 'rotated') },
  { id: 'annotate', name: 'Annotate PDF', blurb: 'Highlight, draw, add notes and shapes', action: 'Save PDF', where: 'device', accept: PDF, editor: 'annotate', preload: warm,
    run: async (f, _, c) => (await editing()).editPdf(f[0], c.items, {}, 'annotated') },
  { id: 'replace-text', name: 'Cover and replace text', blurb: 'Change a line, add text and pictures', action: 'Save PDF', where: 'device', accept: PDF, editor: 'replace', preload: () => { warm(); texting().catch(() => {}) },
    run: async (f, _, c) => (await editing()).editPdf(f[0], c.items, {}, 'edited') },
  { id: 'fill-form', name: 'Fill PDF form', blurb: 'Type into form fields and save', action: 'Save form', where: 'device', accept: PDF, editor: 'form', preload: () => { warm(); unlockable() },
    fields: [{ key: 'fix', label: 'After filling', type: 'select', value: '', options: [['', 'Keep fields editable'], ['flatten', 'Flatten, so they cannot be changed']] }],
    run: async (f, v, c) => (await editing()).editPdf(f[0], [], c.fills, 'filled', v.fix === 'flatten') },
  { id: 'pdf-text', name: 'PDF to text', blurb: 'Copy it out as plain text or Markdown', action: 'Get the text', where: 'device', accept: PDF, preload: () => { texting().catch(() => {}) },
    fields: [{ key: 'format', label: 'Format', type: 'select', value: 'txt', options: [['txt', 'Plain text'], ['md', 'Markdown']] }],
    run: async (f, v, c) => (await texting()).pdfToText(f[0], v.format, c.say) },
  { id: 'compare', name: 'Compare PDFs', blurb: 'See what changed between two versions', action: 'Compare', where: 'device', accept: PDF, many: true, min: 2, max: 2, preload: () => { texting().catch(() => {}) },
    tip: 'Put the older version first and the newer one second.',
    run: async (f, _, c) => (await texting()).compare(f, c.say) },
  { id: 'privacy-check', name: 'Privacy check', blurb: 'See what a file gives away', action: 'Check files', where: 'device', accept: ['pdf', ...IMG], many: true, sortable: false, preload: () => { privacy().catch(() => {}) },
    run: async (f, _, c) => (await privacy()).check(f, c.say) },
  { id: 'share-safe', name: 'Share safely', blurb: 'Strip hidden details and lock, in one step', action: 'Make copy to share', where: 'device', accept: PDF, preload: () => { privacy().catch(() => {}); unlockable() },
    fields: [
      { key: 'pw', label: 'Password, if you want one', type: 'password', value: '', optional: true, hint: "At least 8 characters. It can't be recovered if you lose it." },
      { key: 'again', label: 'Repeat password', type: 'password', value: '', optional: true }],
    run: async (f, v, c) => (await privacy()).shareSafely(f[0], v.pw, v.again, c.say) },
  { id: 'batch', name: 'Batch PDF tool', blurb: 'One action for many PDFs at once', action: 'Do it to all', where: 'device', accept: PDF, many: true, sortable: false, preload: () => { import('./batch').catch(() => {}); unlockable() },
    fields: [
      { key: 'job', label: 'What to do to every file', type: 'select', value: 'clean', options: [['clean', 'Remove hidden details'], ['protect', 'Add the same password'], ['unlock', 'Remove the same password'], ['watermark', 'Watermark'], ['numbers', 'Add page numbers'], ['rotate', 'Rotate every page'], ['a4', 'Fit pages to A4'], ['flatten', 'Flatten'], ['jpg', 'Save pages as JPG'], ['text', 'Save the text']] },
      { key: 'pw', label: 'Password', type: 'password', value: '', hint: 'At least 8 characters.', when: ['job', ['protect']] },
      { key: 'again', label: 'Repeat password', type: 'password', value: '', when: ['job', ['protect']] },
      { key: 'old', label: 'Current password', type: 'password', value: '', when: ['job', ['unlock']] },
      { key: 'text', label: 'Watermark text', type: 'text', value: 'Confidential', when: ['job', ['watermark']] },
      { key: 'turn', label: 'Turn', type: 'select', value: '90', options: [['90', 'Right'], ['270', 'Left'], ['180', 'Upside down']], when: ['job', ['rotate']] }],
    run: async (f, v, c) => (await import('./batch')).batch(f, v, c.say, c.signal) },
  { id: 'ai-explain', name: 'Explain this letter', blurb: 'A notice or bill in plain words, in your language', action: 'Explain it', where: 'server', accept: PDF, ai: true, group: 'ai',
    fields: [{ key: 'option', label: 'Explain in', type: 'select', value: 'English', options: ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Urdu'].map(l => [l, l] as [string, string]) }],
    run: (f, v, c) => runOnServer('ai-explain', f[0], v.option, c.say, c.signal) },
  { id: 'redact', name: 'Redact and mask', blurb: 'Permanently hide Aadhaar, PAN and other private details', action: 'Remove marked areas', where: 'device', accept: ['pdf', ...IMG], editor: 'redact',
    preload: () => { redacting().catch(() => {}); local() },
    run: async (f, _, c) => (await redacting()).redact(f[0], c.items, c.say) },
  { id: 'clean', name: 'Remove hidden details', blurb: 'Author, location, dates and attachments', action: 'Clean files', where: 'device', accept: ['pdf', ...IMG], many: true, sortable: false,
    preload: () => { redacting().catch(() => {}); local().then(l => l.loadQpdf()).catch(() => {}) },
    run: async (f, _, c) => (await redacting()).clean(f, c.say) },
  { id: 'crop', name: 'Crop and resize', blurb: 'Trim margins or fit pages to A4', action: 'Save PDF', where: 'device', accept: PDF, preload: warm,
    fields: [
      { key: 'paper', label: 'Page size', type: 'select', value: 'same', options: [['same', 'Leave as it is'], ['a4', 'Fit to A4'], ['letter', 'Fit to Letter'], ['legal', 'Fit to Legal']] },
      ...(['top', 'right', 'bottom', 'left'] as const).map(k => ({ key: k, label: `Trim from ${k}, in mm`, type: 'number' as const, value: '0', min: 0 }))],
    run: async (f, v) => (await editing()).cropAndResize(f[0], [+v.top, +v.right, +v.bottom, +v.left], v.paper) },
  { id: 'flatten', name: 'Flatten PDF', blurb: 'Fix form entries and notes into the page', action: 'Flatten PDF', where: 'device', accept: PDF,
    preload: () => { warm(); local().then(l => l.loadQpdf()).catch(() => {}) },
    run: async f => (await editing()).flatten(f[0]) },
  { id: 'bulk', name: 'Bulk certificates', blurb: 'One template and a CSV make many PDFs', action: 'Make all copies', where: 'device', accept: PDF, editor: 'bulk', preload: warm,
    fields: [{ key: 'csv', label: 'CSV file of names', type: 'csv', value: '', hint: 'The first row names the columns. Write {name} in a text box to use the name column.' }],
    run: async (f, v, c) => (await editing()).bulk(f[0], c.items, v.csv, c.say) },
  { id: 'invoice', name: 'GST invoice', blurb: 'Make a tax invoice PDF', action: 'Create invoice', where: 'device', accept: [], noFile: true, preload: warm,
    fields: [
      { key: 'seller', label: 'Your business name and address', type: 'textarea', value: '' },
      { key: 'sellerGstin', label: 'Your GSTIN', type: 'text', value: '' },
      { key: 'buyer', label: 'Buyer name and address', type: 'textarea', value: '' },
      { key: 'buyerGstin', label: "Buyer's GSTIN, if any", type: 'text', value: '' },
      { key: 'number', label: 'Invoice number', type: 'text', value: '' },
      { key: 'date', label: 'Date', type: 'date', value: '' },
      { key: 'place', label: 'Place of supply', type: 'text', value: '' },
      { key: 'supply', label: 'Type of supply', type: 'select', value: 'intra', options: [['intra', 'Within the state (CGST and SGST)'], ['inter', 'Between states (IGST)']] },
      { key: 'items', label: 'Items, one per line', type: 'textarea', value: '', hint: 'description | HSN | quantity | rate | GST %' }],
    run: async (_, v) => (await editing()).invoice(v) },
  { id: 'to-word', name: 'PDF to Word', blurb: 'Editable text and tables', action: 'Convert to Word', where: 'server', accept: PDF,
    run: (f, v, c) => runOnServer('to-word', f[0], '', c.say, c.signal) },
  { id: 'to-excel', name: 'PDF to Excel', blurb: 'Pull ruled tables into a sheet', action: 'Convert to Excel', where: 'server', accept: PDF,
    run: (f, v, c) => runOnServer('to-excel', f[0], '', c.say, c.signal) },
  { id: 'to-slides', name: 'PDF to PowerPoint', blurb: 'One slide per page', action: 'Convert to slides', where: 'server', accept: PDF,
    run: (f, v, c) => runOnServer('to-slides', f[0], '', c.say, c.signal) },
  { id: 'html', name: 'HTML to PDF', blurb: 'Turn a saved web page into a PDF', action: 'Convert to PDF', where: 'server', accept: ['html', 'htm'],
    run: (f, v, c) => runOnServer('html', f[0], '', c.say, c.signal) },
  { id: 'ai-chat', name: 'Chat with PDF', blurb: 'Ask a question, get cited pages', action: 'Ask', where: 'server', accept: PDF, ai: true, group: 'ai', fields: [{ key: 'option', label: 'Your question', type: 'textarea', value: '' }],
    run: (f, v, c) => runOnServer('ai-chat', f[0], v.option, c.say, c.signal) },
  { id: 'ai-summary', name: 'Summarise PDF', blurb: 'The main points in brief', action: 'Summarise', where: 'server', accept: PDF, ai: true, group: 'ai', fields: [{ key: 'option', label: 'Length', type: 'select', value: 'short', options: [['short', 'Five bullet points'], ['detailed', 'Detailed']] }],
    run: (f, v, c) => runOnServer('ai-summary', f[0], v.option, c.say, c.signal) },
  { id: 'ai-translate', name: 'Translate PDF', blurb: 'Into Indian languages or English', action: 'Translate', where: 'server', accept: PDF, ai: true, group: 'ai', fields: [{ key: 'option', label: 'Translate into', type: 'select', value: 'Hindi', options: [['Hindi', 'Hindi'], ['Telugu', 'Telugu'], ['English', 'English'], ['Tamil', 'Tamil'], ['Kannada', 'Kannada'], ['Malayalam', 'Malayalam'], ['Marathi', 'Marathi'], ['Bengali', 'Bengali'], ['Gujarati', 'Gujarati'], ['Urdu', 'Urdu']] }],
    run: (f, v, c) => runOnServer('ai-translate', f[0], v.option, c.say, c.signal) },
  { id: 'ai-extract', name: 'Invoice and resume data', blurb: 'Fields into a spreadsheet', action: 'Extract data', where: 'server', accept: PDF, ai: true, group: 'ai', fields: [{ key: 'option', label: 'What is it?', type: 'select', value: 'invoice', options: [['invoice', 'Invoice'], ['resume', 'Resume']] }],
    run: (f, v, c) => runOnServer('ai-extract', f[0], v.option, c.say, c.signal) },
  { id: 'ocr', name: 'Make scans searchable', blurb: 'Read the text in scanned pages', action: 'Read the text', where: 'server', accept: PDF,
    fields: [{ key: 'option', label: 'Language in the scan', type: 'select', value: 'eng', options: [] }],
    run: (f, v, c) => runOnServer('ocr', f[0], v.option, c.say, c.signal) },
  { id: 'office', name: 'Office to PDF', blurb: 'Word, Excel and PowerPoint', action: 'Convert to PDF', where: 'server',
    accept: ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'],
    fields: [{ key: 'option', label: 'Kind of PDF', type: 'select', value: '', options: [['', 'Standard'], ['pdfa', 'PDF/A, for archiving']] }],
    run: (f, v, c) => runOnServer('office', f[0], v.option, c.say, c.signal) },
  { id: 'compress', name: 'Compress PDF', blurb: 'Shrink the photos inside a PDF', action: 'Compress PDF', where: 'server', accept: PDF,
    fields: [{ key: 'option', label: 'Size', type: 'select', value: 'balanced', options: [['light', 'Best looking'], ['balanced', 'Balanced'], ['small', 'Smallest']] }],
    run: (f, v, c) => runOnServer('compress', f[0], v.option, c.say, c.signal) },
]

const NAMES: Record<string, string> = {
  eng: 'English', hin: 'Hindi', tel: 'Telugu', tam: 'Tamil', kan: 'Kannada', mal: 'Malayalam', mar: 'Marathi',
  ben: 'Bengali', guj: 'Gujarati', pan: 'Punjabi', ori: 'Odia', urd: 'Urdu', ara: 'Arabic', fra: 'French', deu: 'German', spa: 'Spanish',
}
export function languageOptions(h: Health | null): [string, string][] {
  const have = (h?.languages ?? ['eng']).filter(l => NAMES[l])
  const order = Object.keys(NAMES)
  return have.sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .flatMap(l => (l === 'eng' ? [[l, NAMES[l]]] : [[l, NAMES[l]], ...(have.includes('eng') ? [[`${l}+eng`, `${NAMES[l]} and English`]] : [])]) as [string, string][])
}
