// One action for many PDFs. A file that fails is named in the result, and the rest still go through.
import { zipSync } from 'fflate'
import { plural, stem, type Output } from '../lib/files'
import { flatten, cropAndResize } from './edit'
import { numberPages, pdfToImages, protect, turnAll, unlock, watermark, type Progress } from './local'
import { clean } from './redact'
import { pdfToText } from './text'

export async function batch(files: File[], v: Record<string, string>, say: Progress, signal: AbortSignal): Promise<Output[]> {
  const quiet = () => {}
  const jobs: Record<string, (f: File) => Promise<Output[]>> = {
    clean: f => clean([f], quiet),
    protect: f => protect(f, v.pw, v.again),
    unlock: f => unlock(f, v.old),
    watermark: f => watermark(f, v.text, 20, 'once'),
    numbers: f => numberPages(f, 'plain', 'bottom-center', 1),
    rotate: f => turnAll(f, +v.turn),
    a4: f => cropAndResize(f, [0, 0, 0, 0], 'a4'),
    flatten,
    jpg: f => pdfToImages(f, 'image/jpeg', 150, quiet),
    text: f => pdfToText(f, 'txt', quiet),
  }
  if (v.job === 'protect' && (v.pw.length < 8 || v.pw !== v.again)) throw new Error(v.pw !== v.again ? "The two passwords don't match." : 'Use at least 8 characters.')
  if (v.job === 'watermark' && !v.text.trim()) throw new Error('Type the watermark text first.')
  const out: Record<string, Uint8Array> = {}, failed: string[] = []
  let last: unknown
  for (const [i, f] of files.entries()) {
    if (signal.aborted) break
    say(`Working on file ${i + 1} of ${files.length}`)
    try {
      for (const o of await jobs[v.job](f)) {
        let name = o.name
        for (let n = 2; name in out; n++) name = `${stem(o.name)} (${n}).${o.name.split('.').pop()}` // two files can share a name
        out[name] = new Uint8Array(await o.blob.arrayBuffer())
      }
    } catch (e) { last = e; failed.push(f.name) }
  }
  if (failed.length === files.length) throw last
  return [{ name: `batch-${v.job}.zip`, blob: new Blob([zipSync(out, { level: 0 }) as BlobPart], { type: 'application/zip' }),
    note: `${plural(files.length - failed.length, 'PDF')} done.${failed.length ? ` Not done: ${failed.join(', ')}. ${(last as Error).message}` : ''}` }]
}
