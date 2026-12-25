// Visit counts for a self-hosted Umami. Off unless the build has VITE_STATS_ID.
// Never pass file names, file contents or anything a person typed.
import { TOOLS } from '../engine/registry'

const SITE = import.meta.env.VITE_STATS_ID as string | undefined
export const STATS_ON = !!SITE

const screens = new Set(['dashboard', 'chat', 'login', 'signup', 'account', 'admin', ...TOOLS.map(t => t.id)])
let first = true

function send(route: string, name?: string) {
  if (!SITE || navigator.doNotTrack === '1') return
  // Only known screen names leave the browser, whatever is in the address bar.
  const query = new URLSearchParams([...new URLSearchParams(location.search)].filter(([k]) => /^utm_(source|medium|campaign)$/.test(k)))
  let referrer = ''
  try { const from = new URL(document.referrer); if (from.host !== location.host) referrer = from.origin } catch { /* came directly */ }
  const url = `/${screens.has(route) ? route : ''}${first && query.size ? `?${query}` : ''}`
  const payload = { website: SITE, hostname: location.hostname, language: navigator.language, screen: `${screen.width}x${screen.height}`, title: route && screens.has(route) ? route : 'home', url, referrer: first ? referrer : '', name }
  if (!name) first = false
  fetch('/stats/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'event', payload }), keepalive: true, credentials: 'omit' }).catch(() => {})
}

export const countView = (route: string) => send(route)
export const countDone = (tool: string) => send(tool, 'tool-done')
