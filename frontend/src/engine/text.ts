// Reading the text of a PDF: plain text, Markdown, comparing two versions, and finding lines to replace. All in the browser.
import * as pdfjs from 'pdfjs-dist'
import { plural, stem, type Output, type Part } from '../lib/files'
import { paint, view, type Progress } from './local'

/** One line of text, measured in points from the top left of the page as the reader sees it. `y` is the baseline. */
export type Line = { text: string; x: number; y: number; right: number; size: number; flat: boolean; font: string }

/** Wide gaps, as between columns or table cells, become a tab, or start a new line when `split` is on. */
async function linesOf(page: pdfjs.PDFPageProxy, split = false): Promise<Line[]> {
  const port = page.getViewport({ scale: 1 })
  const { items, styles } = await page.getTextContent()
  const out: Line[] = []
  let line: Line | undefined, space = false
  for (const t of items) {
    if (!('str' in t)) continue
    if (t.str.trim()) {
      const [a, b, c, d, x, y] = pdfjs.Util.transform(port.transform, t.transform)
      const size = Math.hypot(c, d) || 1, flat = a > 0 && Math.abs(b) < a * 0.02
      const gap = line ? (x < line.x && t.dir === 'rtl' ? line.x - x - t.width : x - line.right) : 0
      const same = line && flat && line.flat && Math.abs(y - line.y) < size * 0.5 && (t.dir === 'rtl' || gap > -size)
      if (line && same && !(split && gap > size * 1.5)) {
        line.text += (gap > size * 2.5 ? '\t' : space || gap > size * 0.2 ? ' ' : '') + t.str
        line.x = Math.min(line.x, x)
        line.right = Math.max(line.right, x + t.width)
        line.size = Math.max(line.size, size)
      } else {
        line = { text: t.str, x, y, right: x + t.width, size, flat, font: t.fontName }
        out.push(line)
      }
      space = false
    } else if (t.str) space = true
    if (t.hasEOL) space = true
  }
  for (const l of out) { l.text = l.text.replace(/ +/g, ' ').trim(); l.font = `${l.font}|${styles[l.font]?.fontFamily ?? ''}` }
  return out
}

/** Lines on one page that can be clicked and replaced. */
export async function linesToReplace(file: File, n: number) {
  const doc = await view(file)
  try {
    const page = await doc.getPage(n)
    const { width, height } = page.getViewport({ scale: 1 })
    const lines = (await linesOf(page, true)).filter(l => l.flat)
    await page.getOperatorList() // loads the fonts, so their real names can be read
    return lines.map(l => {
      const [id, family] = l.font.split('|')
      let name = ''
      try { name = page.commonObjs.has(id) ? String(page.commonObjs.get(id)?.name ?? '') : '' } catch { /* keep the default look */ }
      const font = /mono|courier|consol/i.test(name + family) ? 'mono' as const : /times|roman|georgia|garamond|cambria/i.test(name) || family === 'serif' ? 'serif' as const : 'sans' as const
      return {
        text: l.text, font, bold: /bold|black|heavy/i.test(name), size: l.size / height, base: l.y / height,
        x: (l.x - 1) / width, y: (l.y - l.size * 0.92) / height, w: (l.right - l.x + 2) / width, h: (l.size * 1.2) / height,
      }
    })
  } finally { doc.loadingTask.destroy() }
}
export type Replaceable = Awaited<ReturnType<typeof linesToReplace>>[number]

const BULLET = /^[•●▪◦‣·–-]\s+/

function markdown(pages: Line[][]) {
  // The size most of the letters use is body text. Clearly larger lines are headings.
  const count = new Map<number, number>()
  for (const l of pages.flat()) count.set(Math.round(l.size * 2) / 2, (count.get(Math.round(l.size * 2) / 2) ?? 0) + l.text.length)
  const body = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12
  const safe = (s: string) => s.replace(/([\\*_`<])/g, '\\$1').replace(/^(#|>|\+ |\d+(?=\)))/, '\\$1').replace(/\t/g, ' | ')
  return pages.map(lines => {
    const full = Math.max(...lines.map(l => l.right - l.x), 1)
    let out = '', last: Line | undefined, lastHead = ''
    for (const l of lines) {
      const ratio = l.size / body
      const head = l.text.length > 160 ? '' : ratio >= 1.6 ? '# ' : ratio >= 1.3 ? '## ' : ratio >= 1.12 ? '### ' : ''
      const bullet = BULLET.test(l.text)
      const text = safe(l.text.replace(BULLET, ''))
      const near = !!last && l.y > last.y && l.y - last.y < Math.max(l.size, last.size) * 1.7
      if (!last) out = head + (bullet ? '- ' : '') + text
      else if (bullet) out += (near ? '\n' : '\n\n') + '- ' + text
      else if (near && head === lastHead && (head || last.right - last.x > full * 0.75)) out += ' ' + text
      else if (near && !head && !lastHead) out += '  \n' + text
      else out += '\n\n' + head + text
      last = l
      lastHead = head
    }
    return out
  }).filter(Boolean).join('\n\n')
}

const plain = (lines: Line[]) => lines.map((l, i) => {
  const p = lines[i - 1]
  return (p ? (l.y > p.y + p.size * 1.8 || l.y < p.y - p.size ? '\n\n' : '\n') : '') + l.text
}).join('')

export async function pdfToText(file: File, format: string, say: Progress): Promise<Output[]> {
  const doc = await view(file)
  const pages: Line[][] = []
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      say(`Reading page ${n} of ${doc.numPages}`)
      const page = await doc.getPage(n)
      pages.push(await linesOf(page))
      page.cleanup()
    }
  } finally { doc.loadingTask.destroy() }
  const blank = pages.filter(p => !p.length).length
  if (blank === pages.length) throw new Error('This PDF has no readable text. If it is a scan, run "Make scans searchable" first.')
  const md = format === 'md'
  const text = (md ? markdown(pages) : pages.map(plain).filter(Boolean).join('\n\n')) + '\n'
  return [{ name: `${stem(file.name)}.${md ? 'md' : 'txt'}`, blob: new Blob([text], { type: md ? 'text/markdown' : 'text/plain' }), text,
    note: blank ? `${plural(blank, 'page')} had no readable text (a scan or picture).` : undefined }]
}

type Op = ['same' | 'del' | 'add', number]

/** Myers' shortest edit. Gives up past `cap` changes, because the working memory grows with the square of it. */
export function diff(a: string[], b: string[], cap: number): Op[] | null {
  let s = 0, ea = a.length, eb = b.length
  while (s < ea && s < eb && a[s] === b[s]) s++
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
  const n = ea - s, m = eb - s, max = Math.min(cap, n + m)
  const v = new Int32Array(2 * max + 3), trace: Int32Array[] = []
  const mid = max + 1
  let found = -1
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice(mid - d - 1, mid + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[mid + k - 1] < v[mid + k + 1]) ? v[mid + k + 1] : v[mid + k - 1] + 1
      while (x < n && x - k < m && a[s + x] === b[s + x - k]) x++
      v[mid + k] = x
      if (x >= n && x - k >= m) { found = d; break outer }
    }
  }
  if (found < 0) return null
  const back: Op[] = []
  let x = n, y = m
  for (let d = found; d >= 0; d--) {
    const t = trace[d], at = (k: number) => t[k + d + 1], k = x - y
    const from = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1
    const px = d ? at(from) : 0, py = d ? px - from : 0
    while (x > px && y > py) { back.push(['same', s + --x]); y-- }
    if (!d) break
    if (from === k + 1) back.push(['add', s + --y]); else back.push(['del', s + --x])
  }
  const same = (from: number, to: number) => Array.from({ length: to - from }, (_, i): Op => ['same', from + i])
  return [...same(0, s), ...back.reverse(), ...same(ea, a.length)]
}

type Change = { page: number; parts: Part[] }
const AROUND = 8

function changes(a: string[], b: string[], pa: number[], pb: number[], ops: Op[]): Change[] {
  // Changes with only a word or two between them read better as one.
  const spans: [number, number][] = []
  ops.forEach(([k], i) => {
    if (k === 'same') return
    const last = spans[spans.length - 1]
    if (last && i - last[1] <= 3) last[1] = i
    else spans.push([i, i])
  })
  return spans.map(([from, to], n) => {
    const parts: Part[] = []
    const put = (kind: Part[0], word: string) => { const p = parts[parts.length - 1]; if (p?.[0] === kind) p[1] += ' ' + word; else parts.push([kind, word]) }
    const start = Math.max(n ? spans[n - 1][1] + 1 : 0, from - AROUND), end = Math.min(n < spans.length - 1 ? spans[n + 1][0] - 1 : ops.length - 1, to + AROUND)
    for (let i = start; i < from; i++) put('same', a[ops[i][1]])
    for (let i = from; i <= to;) { // removed words first, then the ones that took their place
      if (ops[i][0] === 'same') { put('same', a[ops[i++][1]]); continue }
      let j = i
      while (j <= to && ops[j][0] !== 'same') j++
      for (const kind of ['del', 'add'] as const) for (let q = i; q < j; q++) if (ops[q][0] === kind) put(kind, (kind === 'del' ? a : b)[ops[q][1]])
      i = j
    }
    for (let i = to + 1; i <= end; i++) put('same', a[ops[i][1]])
    const first = ops.slice(from, to + 1).find(o => o[0] === 'add')
    return { page: first ? pb[first[1]] : pa[ops[from][1]], parts }
  })
}

async function wordsOf(doc: pdfjs.PDFDocumentProxy, name: string, say: Progress) {
  const pages: string[][] = []
  for (let n = 1; n <= doc.numPages; n++) {
    say(`Reading ${name}, page ${n} of ${doc.numPages}`)
    pages.push((await linesOf(await doc.getPage(n))).flatMap(l => l.text.normalize('NFKC').split(/\s+/).filter(Boolean)))
  }
  if (!pages.some(p => p.length)) throw new Error(`${name} has no readable text. If it is a scan, run "Make scans searchable" on it first.`)
  return pages
}

/** True when two pages with the same words don't look the same: a stamp, signature or picture was changed. */
async function looksDifferent(a: pdfjs.PDFDocumentProxy, b: pdfjs.PDFDocumentProxy, n: number) {
  const [p, q] = [await paint(a, n, { width: 600 }), await paint(b, n, { width: 600 })]
  if (Math.abs(p.height - q.height) > 2) return true
  const h = Math.min(p.height, q.height)
  const x = p.getContext('2d')!.getImageData(0, 0, p.width, h).data, y = q.getContext('2d')!.getImageData(0, 0, p.width, h).data
  let off = 0
  for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 90) off++
  return off > 40
}

const html = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export async function compare(files: File[], say: Progress): Promise<Output[]> {
  if (files.length !== 2) throw new Error('Choose exactly two PDFs: the older version first, then the newer one.')
  const old = await view(files[0]), now = await view(files[1]).catch(e => { old.loadingTask.destroy(); throw e })
  try {
    const A = await wordsOf(old, files[0].name, say), B = await wordsOf(now, files[1].name, say)
    say('Comparing the words')
    const run = (x: string[][], y: string[][], first: number, cap: number) => {
      const a = x.flat(), b = y.flat(), ops = diff(a, b, cap)
      return ops && changes(a, b, x.flatMap((p, i) => p.map(() => first + i)), y.flatMap((p, i) => p.map(() => first + i)), ops)
    }
    let list = run(A, B, 1, 3000), paged = false
    if (!list) { // very different files: compare page 1 with page 1, and so on
      paged = true
      list = Array.from({ length: Math.max(A.length, B.length) }, (_, i) => run([A[i] ?? []], [B[i] ?? []], i + 1, 20000) ?? []).flat()
    }
    const looks: number[] = []
    for (let n = 1; n <= Math.min(A.length, B.length); n++) {
      if (A[n - 1].join(' ') !== B[n - 1].join(' ')) continue
      say(`Checking how page ${n} looks`)
      if (await looksDifferent(old, now, n)) looks.push(n)
    }
    const summary = [
      list.length ? `${plural(list.length, 'change')} in the wording.` : 'The wording is the same.',
      A.length !== B.length ? `${files[0].name} has ${plural(A.length, 'page')}, ${files[1].name} has ${B.length}.` : '',
      looks.length ? `Same words but a different look on page ${looks.join(', ')}: check for a changed picture, stamp, signature or layout.` : '',
      paged ? 'The files are very different, so they were compared page by page.' : '',
    ].filter(Boolean).join(' ')
    const tag = { same: 'span', del: 'del', add: 'ins' }
    const report = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Comparison</title>
<style>body{max-width:820px;margin:40px auto;padding:0 20px;font:17px/1.6 system-ui,sans-serif;color:#14204a}h1{font-size:28px}section{border-top:1px solid #c9d3ee;padding:14px 0}b{display:block;font-size:14px;color:#53608a}del{background:#fde0df;color:#98161f}ins{background:#d9f2df;color:#0d5a26;text-decoration:none}</style>
<h1>What changed</h1><p>From <strong>${html(files[0].name)}</strong> to <strong>${html(files[1].name)}</strong></p><p>${html(summary)}</p>
${list.map(c => `<section><b>Page ${c.page}</b>${c.parts.map(([k, t]) => `<${tag[k]}>${html(t)}</${tag[k]}>`).join(' ')}</section>`).join('\n')}</html>`
    return [{ name: `${stem(files[1].name)}-changes.html`, blob: new Blob([report], { type: 'text/html' }), note: summary, changes: list }]
  } finally { old.loadingTask.destroy(); now.loadingTask.destroy() }
}
