/** Clean History-API navigation and per-route SEO meta tags. */
export function currentRoute(): string {
  if (location.hash.startsWith('#/')) return location.hash.slice(2).replace(/^\/+|\/+$/g, '')
  return location.pathname.replace(/^\/+|\/+$/g, '')
}

export function navigate(to: string): void {
  const path = to ? `/${to.replace(/^\/+/, '')}` : '/'
  if (location.pathname !== path || location.hash) {
    history.pushState(null, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }
}

export function setSeoMeta(title: string, description: string, path: string): void {
  document.title = title
  const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]')
  if (metaDesc) metaDesc.content = description
  const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]')
  if (ogTitle) ogTitle.content = title
  const ogDesc = document.querySelector<HTMLMetaElement>('meta[property="og:description"]')
  if (ogDesc) ogDesc.content = description
  const url = `${location.origin}${path === '/' ? '/' : `/${path.replace(/^\/+/, '')}`}`
  let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
  if (!canonical) {
    canonical = document.createElement('link')
    canonical.rel = 'canonical'
    document.head.appendChild(canonical)
  }
  canonical.href = url
  const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]')
  if (ogUrl) ogUrl.content = url
}
