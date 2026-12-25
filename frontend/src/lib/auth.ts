// Who is signed in. The session itself is an HttpOnly cookie that this code can't read.
import { useSyncExternalStore } from 'react'
import { useUser } from './activity'
import { demo } from './demo'
import { navigate } from './nav'

export type User = { id: number; email: string; name: string; role: 'user' | 'admin'; created: number }
type State = { user: User | null | undefined; signup: boolean; offline: boolean }

let state: State = { user: undefined, signup: true, offline: false }
const listeners = new Set<() => void>()

function set(next: Partial<State>) {
  state = { ...state, ...next }
  if ('user' in next) useUser(next.user?.id)
  listeners.forEach(f => f())
}

export const useAuth = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => state)
export const signedOut = () => set({ user: null })

export async function api<T = void>(url: string, body?: unknown): Promise<T> {
  if (import.meta.env.VITE_PREVIEW) return demo(url, body) as T
  let r: Response
  try {
    r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  } catch { throw new Error('The server could not be reached. Check your connection and try again.') }
  if (!r.ok) {
    const detail = await r.json().then(b => b.detail, () => null)
    if (r.status === 401 && state.user) signedOut()
    throw new Error(typeof detail === 'string' ? detail : r.status === 429 ? 'Too many tries. Wait a minute and try again.' : 'The server had a problem. Try again in a minute.')
  }
  return (r.status === 204 ? undefined : await r.json()) as T
}

export async function loadMe() {
  try {
    const me = await api<{ user: User | null; signup: boolean }>('/api/me')
    set({ ...me, offline: false })
  } catch { set({ user: null, offline: true }) }
}

export async function signIn(kind: 'login' | 'signup', body: { email: string; password: string; name?: string }) {
  set({ user: await api<User>(`/api/auth/${kind}`, body) })
}

export async function signOut() {
  await api('/api/auth/logout', {}).catch(() => {})
  navigate('')
  signedOut()
}

export const countTask = (tool: string) => { api('/api/activity', { tool }).catch(() => {}) }
