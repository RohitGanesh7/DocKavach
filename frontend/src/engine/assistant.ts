// Talking to the assistant: shared by the floating helper and the chat page.
import { useState } from 'react'
import { TOOLS, type Tool } from './registry'
import type { Health } from './server'
import { signedOut } from '../lib/auth'

export type Turn = { role: 'user' | 'assistant'; content: string; tools?: Tool[]; local?: boolean }

// Words people use for each job, for finding a tool without any AI.
const WORDS: Record<string, string> = {
  merge: 'merge join combine', pages: 'reorder organise organize sort page', split: 'split separate extract range', 'images-to-pdf': 'photo image jpg to pdf',
  scan: 'scan camera paper', 'pdf-to-images': 'pdf to jpg png image', heic: 'heic iphone', 'target-size': 'kb size limit portal resize',
  'shrink-images': 'shrink image smaller', edit: 'sign signature fill form edit highlight', crop: 'crop margin trim', flatten: 'flatten',
  'safe-id': 'safe id copy aadhaar pan kyc share proof', kit: 'application exam job form photo signature certificates portal upload', 'ai-explain': 'explain letter notice bill understand meaning',
  redact: 'redact mask hide blackout aadhaar aadhar pan private', clean: 'metadata hidden details author location exif clean remove',
  watermark: 'watermark stamp', numbers: 'page number', protect: 'password lock protect encrypt', unlock: 'unlock remove password',
  bulk: 'certificate bulk letters csv', invoice: 'invoice gst bill', ocr: 'ocr searchable text scanned', compress: 'compress reduce smaller pdf',
  office: 'word excel powerpoint docx to pdf', html: 'html web page', 'to-word': 'pdf to word docx', 'to-excel': 'pdf to excel table',
  'to-slides': 'pdf to powerpoint slides', 'ai-chat': 'ask question chat pdf', 'ai-summary': 'summary summarise summarize',
  'ai-translate': 'translate hindi telugu',
  'delete-pages': 'delete remove page', rotate: 'rotate turn sideways', annotate: 'annotate highlight draw note comment shape arrow', 'replace-text': 'edit change replace text correct cover whiteout picture',
  'fill-form': 'fill form field', 'pdf-text': 'text markdown copy extract', compare: 'compare difference changed version', 'privacy-check': 'check privacy metadata reveal', 'share-safe': 'share send safe safely email', batch: 'batch many multiple all files', 'ai-extract': 'extract data resume invoice',
}

export function find(question: string) {
  const asked = new Set(question.toLowerCase().match(/[a-z]+/g)?.filter(w => !['a', 'the', 'to', 'i', 'my', 'how', 'do', 'can', 'pdf'].includes(w)))
  return TOOLS.map(t => ({ t, score: (WORDS[t.id] ?? '').split(' ').filter(w => asked.has(w) || asked.has(w + 's')).length }))
    .filter(x => x.score).sort((a, b) => b.score - a.score).slice(0, 3).map(x => x.t)
}

export function useAssistant(server: Health | null | undefined) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const ai = !!server?.ai

  const send = async (raw: string) => {
    const question = raw.trim()
    if (!question || busy) return
    const next: Turn[] = [...turns, { role: 'user', content: question }]
    setTurns(next)
    const say = (t: Omit<Turn, 'role'>) => setTurns([...next, { role: 'assistant', ...t }])
    if (!ai) {
      const tools = find(question)
      return say({ local: true, tools, content: tools.length ? 'These tools should help.'
        : "I couldn't match that to a tool. Try words like merge, sign or compress. General questions need the AI, which isn't switched on here." })
    }
    setBusy(true)
    try {
      const messages = next.filter(t => !t.local).slice(-11).map(t => ({ role: t.role, content: t.content.slice(0, 4000) }))
      const r = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) })
      const body = await r.json().catch(() => ({}))
      if (r.status === 401) signedOut()
      if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : r.status === 429 ? 'Too many messages. Wait a minute.' : 'The assistant had a problem. Try again.')
      say({ content: body.reply, tools: TOOLS.filter(t => body.reply.toLowerCase().includes(t.name.toLowerCase())).slice(0, 4) })
    } catch (e) {
      say({ local: true, content: e instanceof TypeError ? 'The server could not be reached.' : (e as Error).message })
    } finally { setBusy(false) }
  }

  return { turns, setTurns, busy, setBusy, ai, send }
}
