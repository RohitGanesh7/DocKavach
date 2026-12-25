// Remembered in this browser only: which tool ran and when, and pinned tools. Never file names or contents.
import { useSyncExternalStore } from 'react'

export type Run = { id: string; at: number }
type State = { runs: Run[]; pins: string[] }
// Kept apart for each account, so people sharing a computer don't see each other's history.
let KEY = 'dockavach.activity'

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { runs: Array.isArray(s.runs) ? s.runs : [], pins: Array.isArray(s.pins) ? s.pins : [] }
  } catch { return { runs: [], pins: [] } }
}

let state = load()
const listeners = new Set<() => void>()

function set(next: State) {
  state = next
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private windows can refuse */ }
  listeners.forEach(f => f())
}

export function useUser(id?: number) {
  const key = id ? `dockavach.activity.${id}` : 'dockavach.activity'
  if (key === KEY) return
  KEY = key
  state = load()
  listeners.forEach(f => f())
}

export const record = (id: string) => set({ ...state, runs: [{ id, at: Date.now() }, ...state.runs].slice(0, 200) })
export const clearRuns = () => set({ ...state, runs: [] })
export const togglePin = (id: string) => set({ ...state, pins: state.pins.includes(id) ? state.pins.filter(p => p !== id) : [...state.pins, id] })
export const useActivity = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => state)
