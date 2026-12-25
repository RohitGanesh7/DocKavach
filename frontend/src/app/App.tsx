import { useEffect, useRef, useState } from 'react'
import { Assistant } from '../components/Assistant'
import { TOOLS } from '../engine/registry'
import { health, type Health } from '../engine/server'
import { Shell } from '../layout/Shell'
import { BRAND } from '../lib/brand'
import { loadMe, useAuth } from '../lib/auth'
import { currentRoute, navigate, setSeoMeta } from '../lib/nav'
import { countView } from '../lib/stats'
import { Account } from '../pages/Account'
import { Admin } from '../pages/Admin'
import { Auth } from '../pages/Auth'
import { ChatPage } from '../pages/ChatPage'
import { Dashboard } from '../pages/Dashboard'
import { Landing } from '../pages/Landing'
import { ToolPage } from '../pages/ToolPage'

const DEFAULT_DESC = 'PDF and document tools that run on your own device. Merge, sort, protect and convert without uploading.'

export function App() {
  const [id, setId] = useState(currentRoute)
  const [files, setFiles] = useState<File[]>([])
  const [server, setServer] = useState<Health | null | undefined>()
  const first = useRef(true)
  const { user } = useAuth()
  const tool = TOOLS.find(t => t.id === id)
  const inApp = !!tool || ['dashboard', 'chat', 'account', 'admin'].includes(id)
  const entry = id === 'login' || id === 'signup'

  useEffect(() => {
    const on = () => setId(currentRoute())
    addEventListener('popstate', on)
    addEventListener('hashchange', on)
    const onLink = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]')
      if (!a || a.target || a.hasAttribute('download')) return
      const href = a.getAttribute('href')
      if (!href || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return
      e.preventDefault()
      navigate(href.slice(1))
    }
    document.addEventListener('click', onLink)
    health().then(setServer)
    loadMe()
    // A file dropped outside a drop area would otherwise make the browser leave the page.
    const stop = (e: DragEvent) => e.preventDefault()
    addEventListener('dragover', stop)
    addEventListener('drop', stop)
    return () => {
      removeEventListener('popstate', on)
      removeEventListener('hashchange', on)
      document.removeEventListener('click', onLink)
      removeEventListener('dragover', stop)
      removeEventListener('drop', stop)
    }
  }, [])

  useEffect(() => {
    if (tool) setSeoMeta(`${tool.name} | ${BRAND}`, `${tool.blurb}. ${tool.where === 'device' ? 'Runs privately on your device with no upload.' : 'Fast private document processing.'}`, `/${tool.id}`)
    else if (id === 'chat') setSeoMeta(`Assistant | ${BRAND}`, 'Find the right PDF or document tool for your task.', '/chat')
    else if (id === 'login') setSeoMeta(`Sign in | ${BRAND}`, 'Sign in to your DocKavach document workspace.', '/login')
    else if (id === 'signup') setSeoMeta(`Create account | ${BRAND}`, 'Create a free DocKavach account for private PDF and document tools.', '/signup')
    else if (!inApp && !entry) setSeoMeta(`${BRAND}: private PDF tools`, DEFAULT_DESC, '/')
    if (first.current) { first.current = false; return }
    scrollTo(0, 0)
    document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
  }, [id])

  useEffect(() => { countView(id) }, [id])

  // Someone who is already signed in has no use for the sign-in screen.
  useEffect(() => { if (entry && user) navigate('dashboard') }, [entry, user])

  const go = (to: string, carry: File[]) => { setFiles(carry); navigate(to) }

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
