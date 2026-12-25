// Made-up data for the single-file preview, which has no server. Not used by the real app.
const now = Date.now() / 1000, day = 86400
const me = { id: 1, email: 'you@example.com', name: 'Preview Admin', role: 'admin', created: now - 40 * day }
const people = ['Asha Rao', 'Imran Shaik', 'Divya Nair']
const users = [me, ...people.map((name, i) => ({ id: i + 2, email: `${name.split(' ')[0].toLowerCase()}@example.com`, name, role: 'user', created: now - (i + 2) * 3 * day }))]
  .map((u, i) => ({ ...u, disabled: 0, last_login: now - i * 5400, seen: now - i * 5400, tasks: 24 - i * 6 }))
const events = Array.from({ length: 12 }, (_, i) => {
  const u = users[i % users.length]
  return { id: i, kind: i === 4 ? 'failed' : i % 5 === 2 ? 'logout' : 'login', email: u.email, name: u.name, ip: `203.0.113.${20 + i % 4}`, agent: i % 3 ? 'Mozilla/5.0 (Windows NT 10.0) Chrome/140' : 'Mozilla/5.0 (Android 15) Chrome/140 Mobile', at: now - i * 7300 }
})

export function demo(url: string, body?: unknown): unknown {
  if (url === '/api/me') return { user: null, signup: true }
  if (url.startsWith('/api/auth/login') || url.startsWith('/api/auth/signup')) return { ...me, ...(body as { name?: string }).name && { name: (body as { name: string }).name } }
  if (url === '/api/account') return { history: events.filter(e => e.email === me.email || e.id < 4), sessions: [{ agent: events[1].agent, ip: events[1].ip, seen: now, here: true }] }
  if (url === '/api/admin/overview') return {
    totals: { users: users.length, online: 2, logins: 9, failed: 1, tasks: 60 },
    days: Array.from({ length: 14 }, (_, i) => ({ at: now - (13 - i) * day, logins: [3, 5, 4, 2, 1, 6, 8, 7, 9, 4, 2, 8, 11, 9][i], failed: i % 5 === 3 ? 2 : i % 7 === 6 ? 1 : 0 })),
    users, events, tools: [['merge', 18], ['safe-id', 14], ['compress', 11], ['edit', 9], ['kit', 8]].map(([tool, n]) => ({ tool, n })),
  }
  return undefined
}
