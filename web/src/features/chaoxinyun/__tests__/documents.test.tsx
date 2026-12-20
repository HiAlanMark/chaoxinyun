import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { GuidePage } from '../documents'
import { handbook } from '../handbook'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useLocation: ({ select }: { select: (url: Location) => string }) =>
    select(window.location),
}))
vi.mock('../index', () => ({
  Portal: ({ reader: Reader }: { reader: ComponentType }) => <Reader />,
}))
vi.mock('@/hooks/use-api-origin', () => ({
  useAPIOrigin: () => 'https://cloud.example',
}))
vi.mock('@/components/copy-button', () => ({
  CopyButton: ({ value, tooltip }: { value: string; tooltip: string }) => (
    <button type='button' data-value={value}>
      {tooltip}
    </button>
  ),
}))

afterEach(() => {
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

it('keeps parameter links and scroll tracking on the interactive article while the initial HTML is being replaced', async () => {
  const slug = 'chat'
  const chapter = handbook.find((p) => p.slug === slug)
  const sections = chapter?.sections ?? []
  expect(sections.length).toBeGreaterThan(2)
  window.history.replaceState(null, '', '/guide/chat#fields-max_tokens')
  const { container } = render(
    <>
      <article data-cxy-public className='cx-doc-article'>
        {sections.map((s) => (
          <section key={s.id} id={s.id} />
        ))}
        <span id='fields-max_tokens' />
      </article>
      <GuidePage />
    </>
  )
  const toc = within(screen.getByRole('navigation', { name: '本页目录' }))
  const article = container.querySelector('article:not([data-cxy-public])')
  const field = article?.querySelector('#fields-max_tokens')
  const liveSections = article?.querySelectorAll('section') ?? []
  const split = sections.findIndex((s) => s.id === 'fields')
  liveSections.forEach((s, idx) =>
    vi
      .spyOn(s, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 140 + (idx - split) * 300, 400, 300))
  )
  fireEvent.scroll(window)
  expect(toc.getByRole('link', { name: '请求参数' })).toHaveAttribute(
    'aria-current',
    'location'
  )
  await waitFor(() => expect(field).toHaveAttribute('data-current'))
  expect(screen.getByRole('button', { name: '复制页面链接' })).toHaveAttribute(
    'data-value',
    window.location.href
  )
  window.history.replaceState(null, '', '/guide/chat#fields-temperature')
  fireEvent(window, new HashChangeEvent('hashchange'))
  expect(field).not.toHaveAttribute('data-current')
  expect(article?.querySelector('#fields-temperature')).toHaveAttribute(
    'data-current'
  )
  const search = screen.getByRole('searchbox', { name: '搜索文档' })
  fireEvent.change(search, { target: { value: 'dynamic_range' } })
  expect(
    screen.getByRole('link', { name: /创建视频任务.*videos/ })
  ).toHaveAttribute('href', '/guide/videos#fields-dynamic_range')
})
