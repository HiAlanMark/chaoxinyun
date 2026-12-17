import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { applyFaviconToDom } from '@/lib/dom-utils'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { Brand, CompanyFiling } from '../navigation'

describe('Site identity', () => {
  afterEach(() => {
    useSystemConfigStore.setState(useSystemConfigStore.getInitialState(), true)
    useSystemConfigStore.persist.clearStorage()
    document.head
      .querySelectorAll('link[rel~="icon"]')
      .forEach((node) => node.remove())
  })

  it('shows one accessible home link through the first load and respects an administrator change', () => {
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <Brand />
      </QueryClientProvider>
    )
    expect(screen.getByRole('img', { name: '超信云' })).toHaveAttribute(
      'src',
      '/cxy/brand.svg'
    )
    act(() => {
      const state = useSystemConfigStore.getState()
      state.setConfig({ systemName: '超信云', logo: '/cxy/mark.svg' })
      state.setLoading(false)
    })
    expect(screen.getByRole('link', { name: '超信云' })).toHaveAttribute(
      'href',
      '/'
    )
    expect(screen.queryByText('超信云')).not.toBeInTheDocument()
    act(() =>
      useSystemConfigStore.getState().setConfig({ logo: '/custom.svg' })
    )
    expect(
      screen.getByRole('link', { name: '超信云' }).querySelector('img')
    ).toHaveAttribute('src', '/custom.svg')
    act(() =>
      useSystemConfigStore
        .getState()
        .setConfig({ systemName: 'Demo', logo: '/cxy/mark.svg' })
    )
    expect(screen.getByRole('link', { name: 'Demo' })).toBeVisible()
    client.clear()
  })

  it.each([true, false])(
    'links the official ICP and public security records (compact=%s)',
    (compact) => {
      const page = render(<CompanyFiling compact={compact} status={null} />)
      try {
        const links = within(page.container).getAllByRole('link')
        expect(
          links.map((node) => [node.textContent, node.getAttribute('href')])
        ).toEqual([
          ['浙ICP备2022008730号', 'https://beian.miit.gov.cn/'],
          [
            '浙公网安备33040202001131号',
            'https://beian.mps.gov.cn/#/query/webSearch?code=33040202001131',
          ],
        ])
        for (const link of links) {
          expect(link).toHaveAttribute('rel', 'noopener noreferrer')
          expect(link).toHaveAttribute('target', '_blank')
        }
        expect(page.container).toHaveTextContent(
          '2022-2027 浙江超信云计算有限公司 版权所有'
        )
        expect(page.container).toHaveTextContent('B1-20233024')
        expect(page.container).not.toHaveTextContent('开源声明')
      } finally {
        page.unmount()
      }
    }
  )

  it('keeps a single square icon as configuration loads and restores a custom icon', () => {
    applyFaviconToDom('/logo.png')
    const icon = document.querySelector('link[rel="icon"]')
    expect(icon).toHaveAttribute(
      'href',
      expect.stringMatching(/\/cxy\/site-icon\.svg$/)
    )
    applyFaviconToDom('/cxy/mark.svg')
    expect(document.querySelector('link[rel="icon"]')).toBe(icon)
    applyFaviconToDom('https://images.example/brand.png')
    expect(document.querySelectorAll('link[rel="icon"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="icon"]')).toHaveAttribute(
      'href',
      'https://images.example/brand.png'
    )
  })
})
