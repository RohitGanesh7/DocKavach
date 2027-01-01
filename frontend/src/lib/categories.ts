import { TOOLS, type Tool } from '../engine/registry'

const GROUPS: [string, string[]][] = [
  ['IDs and applications', ['safe-id', 'kit']],
  ['Organise', ['merge', 'split', 'pages', 'delete-pages', 'rotate', 'crop', 'compress', 'numbers', 'batch', 'compare']],
  ['Edit and sign', ['edit', 'replace-text', 'annotate', 'fill-form', 'watermark', 'flatten', 'bulk', 'invoice']],
  ['Protect', ['share-safe', 'privacy-check', 'redact', 'clean', 'protect', 'unlock']],
  ['Images and scans', ['scan', 'images-to-pdf', 'pdf-to-images', 'heic', 'shrink-images', 'target-size', 'ocr']],
  ['Convert', ['pdf-text', 'to-word', 'to-excel', 'to-slides', 'office', 'html']],
  ['AI', ['ai-explain', 'ai-chat', 'ai-summary', 'ai-translate', 'ai-extract']],
]

export const CATEGORIES = GROUPS.map(([name, ids]) => ({ name, tools: ids.map(id => TOOLS.find(t => t.id === id)!).filter(Boolean) }))
export const categoryOf = (t: Tool) => CATEGORIES.find(c => c.tools.includes(t))?.name ?? ''

export const kinds = (t: Tool) => t.accept.includes('heic') ? 'HEIC or HEIF' : t.accept.includes('html') ? 'HTML' : t.accept.includes('pdf') ? (t.accept.includes('png') ? 'PDF, JPG, PNG or WebP' : 'PDF')
  : t.accept.includes('png') ? 'JPG, PNG or WebP' : 'Word, Excel, PowerPoint or OpenDocument'
