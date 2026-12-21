import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'

import { api } from '@/lib/api'

import { AlipayPageStatus } from '../alipay-page-status'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
it('keeps desktop top-ups gated by the gateway and compliance independently', async () => {
  const result = (gateway: string) => ({
    data: {
      success: true,
      data: {
        configured: true,
        cny: true,
        confirmed: false,
        gateway,
        notify_url: 'https://pay.example.com/api/user/alipay/notify',
      },
    },
  })
  vi.spyOn(api, 'get').mockResolvedValue(result('offline'))
  const check = vi.spyOn(api, 'post').mockResolvedValue(result('ready'))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AlipayPageStatus confirmed={false} />
    </QueryClientProvider>
  )
  expect(await screen.findByText('Alipay app not online')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Check connection' }))
  expect(
    await screen.findByText('Awaiting compliance confirmation')
  ).toBeVisible()
  expect(check).toHaveBeenCalledOnce()
  expect(check.mock.calls[0][0]).toBe('/api/option/alipay_page/check')
  expect(screen.queryByText('Enabled')).toBeNull()
})
