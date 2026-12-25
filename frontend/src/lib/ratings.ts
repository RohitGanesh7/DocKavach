import { useSyncExternalStore } from 'react'
import { api } from './auth'

export type ToolRating = { avg: number; count: number }
type State = { tools: Record<string, ToolRating>; mine: Record<string, number>; loaded: boolean }

let state: State = { tools: {}, mine: {}, loaded: false }
const listeners = new Set<() => void>()

function set(next: State) {
  state = next
  listeners.forEach(f => f())
}

export const useRatings = () => useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f) }, () => state)

export async function loadRatings() {
  if (import.meta.env.VITE_PREVIEW) { set({ ...state, loaded: true }); return }
  try {
    const data = await api<{ tools: Record<string, ToolRating>; mine: Record<string, number> }>('/api/ratings')
    set({ tools: data.tools ?? {}, mine: data.mine ?? {}, loaded: true })
  } catch { /* ignore when offline */ }
}

export async function rateTool(tool: string, stars: number) {
  if (import.meta.env.VITE_PREVIEW) {
    set({
      loaded: true,
      tools: { ...state.tools, [tool]: { avg: stars, count: (state.tools[tool]?.count ?? 0) + (state.mine[tool] ? 0 : 1) } },
      mine: { ...state.mine, [tool]: stars },
    })
    return
  }
  const res = await api<{ tool: string; avg: number; count: number; stars: number }>(`/api/ratings/${encodeURIComponent(tool)}`, { stars })
  set({
    ...state,
    loaded: true,
    tools: { ...state.tools, [res.tool]: { avg: res.avg, count: res.count } },
    mine: { ...state.mine, [res.tool]: res.stars },
  })
}
