// The only file that talks to the server.
import { ext, stem, type Output } from '../lib/files'
import type { Progress } from './local'
import { signedOut } from '../lib/auth'

export type Health = { maxMb: number; languages: string[]; keepMinutes: number; ai: boolean }

export async function health(): Promise<Health | null> {
  if (import.meta.env.VITE_PREVIEW) return null
  try {
    const r = await fetch('/api/health')
    return r.ok ? await r.json() : null
  } catch { return null }
}

async function call(url: string, init: RequestInit) {
  let r: Response
  try {
    r = await fetch(url, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new Error('The server could not be reached. Check your connection and try again.')
  }
  if (!r.ok) {
    if (r.status === 401) signedOut()
    const detail = await r.json().then(b => b.detail, () => null)
    throw new Error(typeof detail === 'string' ? detail
      : r.status === 413 ? 'This file is too large for the server.'
      : r.status === 429 ? 'Too many requests. Wait a minute and try again.'
      : 'The server had a problem. Try again in a minute.')
  }
  return r
}

export async function runOnServer(tool: string, file: File, option: string, say: Progress, signal: AbortSignal): Promise<Output[]> {
  say('Sending the file')
  const query = new URLSearchParams({ ext: ext(file.name) })
  const { id, token } = await (await call(`/api/jobs/${tool}?${query}`, { method: 'POST', body: file, signal, headers: { 'X-Option': encodeURIComponent(option) } })).json()
  const url = `/api/jobs/${id}`
  const headers = { Authorization: `Bearer ${token}` }
  try {
    for (;;) {
      await new Promise(r => setTimeout(r, 700))
      const s = await (await call(url, { headers, signal })).json()
      if (s.status === 'failed') throw new Error(s.error)
      if (s.status === 'done') {
        say('Collecting the result')
        const blob = await (await call(url + '/result', { headers, signal })).blob()
        const end = ({ ocr: '-searchable', compress: '-small', 'ai-chat': '-answer', 'ai-summary': '-summary', 'ai-translate': '-translated', 'ai-extract': '-data' } as Record<string, string>)[tool] ?? ''
        const text = ['txt', 'csv'].includes(s.ext) ? await blob.text() : undefined
        return [{ name: `${stem(file.name)}${end}.${s.ext}`, blob, note: s.note ?? undefined, text }]
      }
      say(s.status === 'queued' ? 'Waiting for a free slot' : 'Working on it')
    }
  } catch (e) {
    fetch(url, { method: 'DELETE', headers }).catch(() => {}) // don't leave it for the 15-minute sweep
    throw e
  }
}
