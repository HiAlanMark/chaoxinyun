import pageMap from '../../../router/cxy_routes.json'
import { CXY_NAME } from './cxy-brand'

type ChapterMeta = { title: string; group: string; summary: string }
type PageMeta = {
  title: string
  description: string
  type?: string
  chapter?: ChapterMeta
}
const publicPages: Record<string, PageMeta> = pageMap.public
const appPages: Record<string, string> = pageMap.app

export function pagePath(raw: string) {
  if (raw.includes('//') || raw.includes('\\')) return ''
  return raw === '/' ? raw : raw.replace(/\/$/, '')
}
function modelSegment(path: string, prefix = '/pricing/') {
  if (!path.startsWith(prefix)) return ''
  // A provider/model ID is a single URL segment. Keep the router and the
  // server's publicPricingID validation in sync after exactly one decode.
  const encoded = path.slice(prefix.length)
  if (encoded.includes('/')) return ''
  try {
    const model = decodeURIComponent(encoded)
    if (
      model === ':model' ||
      /[\\?#%]|\p{Cc}/u.test(model) ||
      model.split('/').some((part) => !part || part === '.' || part === '..') ||
      new TextEncoder().encode(model).length > 200
    ) {
      return ''
    }
    return model
  } catch {
    return ''
  }
}
export function modelPricingURL(id: string, resolution?: string) {
  const path = `/pricing/${encodeURIComponent(id)}`
  return resolution
    ? `${path}?resolution=${encodeURIComponent(resolution)}`
    : path
}

export function modelGuideURL(
  id: string,
  selection?: { api?: string; resolution?: string }
) {
  const path = `/guide/models/${encodeURIComponent(id)}`
  if (!selection) return path
  const params = new URLSearchParams()
  if (selection.api) params.set('api', selection.api)
  if (selection.resolution) params.set('resolution', selection.resolution)
  return params.size ? `${path}?${params}` : path
}

export const guideModelID = (path: string) =>
  modelSegment(pagePath(path), '/guide/models/')

export function modelChapterMeta(id: string): ChapterMeta {
  return {
    title: `${id} 接入指南`,
    group: '模型文档',
    summary: `查看 ${id} 的可用接口、请求参数、调用示例和结果获取方式。`,
  }
}
function pluginCallback(path: string) {
  return /^\/oauth\/plugin\/[a-zA-Z0-9._-]+\/callback$/.test(path)
}
export function availablePath(pathname: string) {
  const path = pagePath(pathname)
  return (
    Object.hasOwn(appPages, path) ||
    (path !== '/pricing/:model' && Object.hasOwn(publicPages, path)) ||
    /^\/guide\/[a-z0-9-]+$/.test(path) ||
    !!guideModelID(path) ||
    !!modelSegment(path) ||
    pluginCallback(path)
  )
}
export function pageMeta(
  pathname: string,
  search = '',
  site = CXY_NAME,
  chapter?: ChapterMeta
): PageMeta {
  const path = pagePath(pathname)
  const model = modelSegment(path)
  const guideID = guideModelID(path)
  if (guideID) chapter = modelChapterMeta(guideID)
  const item = publicPages[model ? '/pricing/:model' : path]
  if (item && path !== '/pricing/:model') {
    const format = (text: string) =>
      text.replaceAll(/\{(site|model)\}/g, (_, part: string) =>
        part === 'site' ? site : model
      )
    return {
      ...item,
      title: format(item.title),
      description: format(item.description),
    }
  }
  if (chapter && path.startsWith('/guide/')) {
    return {
      title: `${chapter.title} · API 文档 | ${site}`,
      description: chapter.summary,
      type: 'TechArticle',
      chapter,
    }
  }
  const query = new URLSearchParams(search)
  let label =
    appPages[path] || (pluginCallback(path) ? '插件授权' : pageMap.app['/404'])
  for (const [route, title] of Object.entries(pageMap.views)) {
    const [prefix, params] = route.split('?')
    const [key, value] = params.split('=')
    if (path === prefix && query.get(key) === value) {
      label = title
      break
    }
  }
  return { title: `${label} | ${site}`, description: `${site} · ${label}` }
}

export function updatePageHead(
  meta: PageMeta,
  site: string,
  address: string,
  pathname: string,
  canIndex = true
) {
  const { title, description, chapter } = meta
  const isPublic = !!meta.type && canIndex
  document.title = title
  function setMeta(key: 'name' | 'property', name: string, value: string) {
    const el = document.head.querySelector<HTMLMetaElement>(
      `meta[${key}="${name}"]`
    )
    if (!value) {
      el?.remove()
      return
    }
    const tag = el ?? document.createElement('meta')
    tag.setAttribute(key, name)
    tag.content = value
    if (!el) document.head.append(tag)
  }
  setMeta('name', 'title', title)
  setMeta('name', 'description', description)
  setMeta(
    'name',
    'robots',
    isPublic ? 'index, follow, max-image-preview:large' : 'noindex, nofollow'
  )
  setMeta('property', 'og:title', title)
  setMeta('property', 'og:site_name', site)
  setMeta('property', 'og:description', description)
  let url = ''
  if (isPublic && address) {
    try {
      const base = new URL(address)
      if (
        (base.protocol === 'https:' || base.protocol === 'http:') &&
        !base.username &&
        !base.password &&
        base.pathname === '/' &&
        !base.search &&
        !base.hash
      ) {
        url = base.origin + pagePath(pathname)
      }
    } catch {
      /* no canonical URL until the public domain has been configured */
    }
  }
  setMeta('property', 'og:url', url)
  const link = document.head.querySelector<HTMLLinkElement>(
    'link[rel=canonical]'
  )
  const schema = document.head.querySelector<HTMLScriptElement>(
    'script[type="application/ld+json"]'
  )
  if (!url) {
    link?.remove()
    schema?.remove()
    return
  }
  const canonical = link ?? document.createElement('link')
  canonical.rel = 'canonical'
  canonical.href = url
  if (!link) document.head.append(canonical)
  const home = new URL('/', url).href
  const json = schema ?? document.createElement('script')
  json.type = 'application/ld+json'
  json.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': meta.type,
    name: url === home ? site : title,
    url,
    description,
    inLanguage: 'zh-CN',
    ...(url === home && site === CXY_NAME
      ? { alternateName: 'CHAO XIN YUN', image: `${home}cxy/og.png` }
      : {}),
    ...(url !== home
      ? { isPartOf: { '@type': 'WebSite', name: site, url: home } }
      : {}),
    ...(meta.type === 'AboutPage'
      ? {
          mainEntity: {
            '@type': 'Organization',
            name: '浙江超信云计算有限公司',
            url: home,
            alternateName: site,
          },
        }
      : {}),
    ...(chapter
      ? { headline: chapter.title, articleSection: chapter.group }
      : {}),
  }).replaceAll('<', '\\u003c')
  if (!schema) document.head.append(json)
}
