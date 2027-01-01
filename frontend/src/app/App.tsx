import { useEffect, useRef, useState } from 'react'
import { Assistant } from '../components/Assistant'
import { TOOLS } from '../engine/registry'
import { health, type Health } from '../engine/server'
import { Shell } from '../layout/Shell'
import { BRAND } from '../lib/brand'
import { loadMe, useAuth } from '../lib/auth'
import { countView } from '../lib/stats'
import { Account } from '../pages/Account'
import { Admin } from '../pages/Admin'
import { Auth } from '../pages/Auth'
import { ChatPage } from '../pages/ChatPage'
import { Dashboard } from '../pages/Dashboard'
import { Landing } from '../pages/Landing'
import { ToolPage } from '../pages/ToolPage'

const route = () => location.hash.slice(2)

export function App() {
  const [id, setId] = useState(route)
  const [files, setFiles] = useState<File[]>([])
  const [server, setServer] = useState<Health | null | undefined>()
  const first = useRef(true)
  const { user } = useAuth()
  const tool = TOOLS.find(t => t.id === id)
  const inApp = !!tool || ['dashboard', 'chat', 'account', 'admin'].includes(id)
  const entry = id === 'login' || id === 'signup'

  useEffect(() => {
    const on = () => setId(route())
    addEventListener('hashchange', on)
    health().then(setServer)
    loadMe()
    // A file dropped outside a drop area would otherwise make the browser leave the page.
    const stop = (e: DragEvent) => e.preventDefault()
    addEventListener('dragover', stop)
    addEventListener('drop', stop)
    return () => { removeEventListener('hashchange', on); removeEventListener('dragover', stop); removeEventListener('drop', stop) }
  }, [])

  useEffect(() => {
    if (tool) document.title = `${tool.name} | ${BRAND}`
    else if (!inApp && !entry) document.title = `${BRAND}: private PDF tools`
    if (first.current) { first.current = false; return }
    scrollTo(0, 0)
    document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
  }, [id])

  useEffect(() => { countView(id) }, [id])

  // Someone who is already signed in has no use for the sign-in screen.
  useEffect(() => { if (entry && user) location.hash = '/dashboard' }, [entry, user])

  const go = (to: string, carry: File[]) => { setFiles(carry); location.hash = `/${to}` }

  if (entry) return <Auth mode={id as 'login' | 'signup'} />
  if (!inApp) return <><Landing files={files} setFiles={setFiles} go={go} server={server} />{user && <Assistant server={server} />}</>
  // The page asked for stays in the address, so it opens as soon as the person is in.
  if (user === undefined) return <main className="waiting" role="status">Opening…</main>
  if (!user) return <Auth mode="login" />
  return <>
    <Shell current={id} server={server}>
      {tool ? <ToolPage key={tool.id} tool={tool} initial={files} server={server} go={go} />
        : id === 'chat' ? <ChatPage server={server} go={go} />
        : id === 'account' ? <Account />
        : id === 'admin' ? <Admin />
        : <Dashboard files={files} setFiles={setFiles} go={go} server={server} />}
    </Shell>
  </>
}
