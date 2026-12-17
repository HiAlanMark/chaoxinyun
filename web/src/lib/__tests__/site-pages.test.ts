import { expect, test } from 'vitest'

import { handbook, documentURL } from '@/features/chaoxinyun/handbook'

import { availablePath, pageMeta, updatePageHead } from '../site-pages'

test('published documents, products and models all have a specific title', () => {
  const pages = [
    '/',
    '/about',
    '/servers',
    '/market',
    '/pricing',
    '/cdn',
    '/pricing/a+b',
    '/pricing/qwen3-0.6b-local',
  ]
  const titles = new Set<string>()
  for (const entry of [
    ...pages.map((path) => ({ path, page: undefined })),
    ...handbook.map((page) => ({ path: documentURL(page), page })),
  ]) {
    const meta = pageMeta(entry.path, '', '超信云', entry.page)
    expect(availablePath(entry.path)).toBe(true)
    expect(meta.type).toBeTruthy()
    expect(meta.title).toContain('超信云')
    expect(meta.description.length).toBeGreaterThan(7)
    expect(titles.has(meta.title)).toBe(false)
    titles.add(meta.title)
  }
})
test.each([
  '/services/models',
  '/services/quickstart/',
  '/chat',
  '/chat/3',
  '/chat2link',
  '/forgot-password',
  '/oauth/github',
  '/reset',
  '/register',
  '/rankings',
  '/dashboard/unavailable',
  '/usage-logs/other',
  '/pricing/%2e%2e',
  '/pricing/%2f',
  '/pricing/:model',
  '/guide/x/y',
  '/system-settings/missing',
  '/profile//',
  '/constructor',
])('%s cannot open an old view', (path) =>
  expect(availablePath(path)).toBe(false)
)
test('SPA transitions replace the current head and keep console pages out of search', () => {
  const navigate = (path: string, query = '') =>
    updatePageHead(
      pageMeta(path, query),
      '超信云',
      'https://cloud.example',
      path
    )
  navigate('/market', '?q=never-in-canonical')
  expect(document.title).toContain('模型库')
  expect(
    document.head.querySelector('link[rel=canonical]')?.getAttribute('href')
  ).toBe('https://cloud.example/market')
  navigate('/pricing')
  expect(document.title).toContain('模型定价')
  expect(
    document.head.querySelectorAll('meta[property="og:title"]')
  ).toHaveLength(1)
  expect(
    document.head.querySelector('script[type="application/ld+json"]')
      ?.textContent
  ).toContain('https://cloud.example/pricing')
  navigate('/wallet', '?show_history=true')
  expect(document.title).toEqual('充值记录 | 超信云')
  expect(document.head.querySelector('link[rel=canonical]')).toBeNull()
  expect(
    document.head.querySelector('script[type="application/ld+json"]')
  ).toBeNull()
  expect(
    document.head.querySelector('meta[name="robots"]')?.getAttribute('content')
  ).toContain('noindex')
  navigate('/keys')
  expect(document.title).toBe('API Keys | 超信云')
  navigate('/about')
  expect(document.title).toContain('关于超信云')
  expect(
    document.head.querySelector('meta[name="robots"]')?.getAttribute('content')
  ).not.toContain('noindex')
})
test('title replacement is literal and does not create script or HTML tags', () => {
  const meta = pageMeta('/pricing/a%3Cimg%3E', '', '$&')
  updatePageHead(meta, '$&', 'https://cloud.example', '/pricing/a%3Cimg%3E')
  expect(document.title).toContain('a<img>')
  expect(document.title).toContain('$&')
  expect(document.head.querySelector('img')).toBeNull()
  expect(
    document.head.querySelector('script[type="application/ld+json"]')
      ?.textContent
  ).not.toContain('<img>')
})
