import { useSyncExternalStore } from 'react'
import type { Tool } from '../engine/registry'
import type { Run } from './activity'
import { categoryOf } from './categories'

export type FocusId = 'all' | 'ids' | 'office' | 'study' | 'privacy'

export type FocusOption = {
  id: FocusId
  label: string
  tagline: string
  tip: string
  picks: { id: string; why: string }[]
}

export const FOCUSES: FocusOption[] = [
  {
    id: 'all',
    label: 'Everything',
    tagline: 'Balanced view of your tools, recent runs, and device privacy.',
    tip: 'Press / anywhere on the dashboard to jump straight to tool search.',
    picks: [
      { id: 'safe-id', why: 'Mask Aadhaar, PAN, or ID numbers before sharing' },
      { id: 'merge', why: 'Combine multiple PDFs into one clean file' },
      { id: 'compress', why: 'Shrink a heavy PDF for email or portals' },
    ],
  },
  {
    id: 'ids',
    label: 'IDs & Applications',
    tagline: 'Built for government portals, KYC, job forms, and exam uploads.',
    tip: 'Most portals reject files over 200–500 KB. Use Target size or Compress after building your kit.',
    picks: [
      { id: 'safe-id', why: 'Black out sensitive digits on ID cards locally' },
      { id: 'kit', why: 'Bundle photo, signature, and documents into one kit' },
      { id: 'target-size', why: 'Hit an exact KB/MB limit for portal uploads' },
    ],
  },
  {
    id: 'office',
    label: 'Office & Paperwork',
    tagline: 'Sign contracts, prepare invoices, watermark drafts, and convert files.',
    tip: 'Flatten a signed PDF before emailing so form fields and signatures cannot be moved.',
    picks: [
      { id: 'edit', why: 'Fill forms, add signatures, and place text' },
      { id: 'invoice', why: 'Generate a clean GST-ready PDF invoice' },
      { id: 'flatten', why: 'Lock annotations and signatures into the page' },
    ],
  },
  {
    id: 'study',
    label: 'Scanning & Study',
    tagline: 'Turn phone photos of notes into searchable, readable PDFs.',
    tip: 'Run OCR on scanned notes so you can search, copy, or summarize them with AI.',
    picks: [
      { id: 'scan', why: 'Straighten and clean up camera scans of paper' },
      { id: 'ocr', why: 'Make scanned pages searchable and selectable' },
      { id: 'ai-summary', why: 'Get key points from long readings quickly' },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy & Cleanup',
    tagline: 'Strip hidden metadata, redact sensitive lines, and lock files.',
    tip: 'Every tool in this group runs 100% on your device—nothing is uploaded.',
    picks: [
      { id: 'redact', why: 'Permanently remove sensitive text and regions' },
      { id: 'clean', why: 'Strip author, GPS, and hidden PDF metadata' },
      { id: 'protect', why: 'Encrypt a PDF with an AES-256 password' },
    ],
  },
]

export const NEXT_STEPS: Record<string, { id: string; reason: string }> = {
  merge: { id: 'compress', reason: 'Joined files can get large—shrink the merged PDF' },
  scan: { id: 'ocr', reason: 'Make your newly scanned pages searchable with OCR' },
  'images-to-pdf': { id: 'target-size', reason: 'Need it under a portal size limit? Set a target KB' },
  edit: { id: 'flatten', reason: 'Lock your signature and form entries into the page' },
  'safe-id': { id: 'kit', reason: 'Ready to bundle this ID with your application kit' },
  redact: { id: 'clean', reason: 'Also strip hidden metadata before sharing the file' },
  split: { id: 'numbers', reason: 'Add fresh page numbers to your extracted document' },
  compress: { id: 'protect', reason: 'Lock the compressed file with a password before sending' },
}

const VALID_FOCUS = new Set<FocusId>(FOCUSES.map(f => f.id))
let focusKey = 'dockavach.focus'

function loadFocus(): FocusId {
  try {
    const raw = localStorage.getItem(focusKey) as FocusId | null
    return raw && VALID_FOCUS.has(raw) ? raw : 'all'
  } catch {
    return 'all'
  }
}

let currentFocus: FocusId = loadFocus()
const listeners = new Set<() => void>()

export function syncFocusUser(userId?: number) {
  const nextKey = userId ? `dockavach.focus.${userId}` : 'dockavach.focus'
  if (nextKey === focusKey) return
  focusKey = nextKey
  currentFocus = loadFocus()
  listeners.forEach(f => f())
}

export function setFocus(next: FocusId) {
  currentFocus = next
  try { localStorage.setItem(focusKey, next) } catch { /* ignore storage errors */ }
  listeners.forEach(f => f())
}

export const useFocus = () => useSyncExternalStore(
  f => { listeners.add(f); return () => listeners.delete(f) },
  () => currentFocus,
)

export type UserSummary = {
  total: number
  todayCount: number
  streak: number
  topTool: { tool: Tool; count: number } | null
  topCategory: { name: string; count: number } | null
  busiestDay: string | null
  localShare: number
}

const dayKey = (ts: number) => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export function summarizeUser(runs: Run[], tools: Tool[]): UserSummary {
  const byId = new Map(tools.map(t => [t.id, t]))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayMs = +today

  const toolCounts = new Map<string, number>()
  const catCounts = new Map<string, number>()
  const weekdayCounts = new Map<string, number>()
  const activeDays = new Set<string>()
  let local = 0
  let todayCount = 0

  for (const r of runs) {
    const t = byId.get(r.id)
    if (t) {
      toolCounts.set(t.id, (toolCounts.get(t.id) ?? 0) + 1)
      const cat = categoryOf(t)
      if (cat) catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1)
      if (t.where === 'device') local++
    }
    if (r.at >= todayMs) todayCount++
    activeDays.add(dayKey(r.at))
    const wd = new Date(r.at).toLocaleDateString('en-IN', { weekday: 'long' })
    weekdayCounts.set(wd, (weekdayCounts.get(wd) ?? 0) + 1)
  }

  let streak = 0
  const cursor = new Date(today)
  if (!activeDays.has(dayKey(+cursor))) cursor.setDate(cursor.getDate() - 1)
  while (activeDays.has(dayKey(+cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }

  let topTool: UserSummary['topTool'] = null
  for (const [id, count] of toolCounts) {
    const tool = byId.get(id)
    if (tool && (!topTool || count > topTool.count)) topTool = { tool, count }
  }

  let topCategory: UserSummary['topCategory'] = null
  for (const [name, count] of catCounts) {
    if (!topCategory || count > topCategory.count) topCategory = { name, count }
  }

  let busiestDay: string | null = null
  let busiestCount = 0
  for (const [day, count] of weekdayCounts) {
    if (count > busiestCount) { busiestDay = day; busiestCount = count }
  }

  return {
    total: runs.length,
    todayCount,
    streak,
    topTool,
    topCategory,
    busiestDay,
    localShare: runs.length ? Math.round((local / runs.length) * 100) : 100,
  }
}
