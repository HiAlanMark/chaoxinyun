import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { outbound, price, GB, orderSpace } from '../api'
import { MediaLibrary } from '../index'

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (s: { auth: { user: { id: number } } }) => unknown) =>
    select({ auth: { user: { id: 61 } } }),
}))
const date = '2026-01-01'
const daily = {
  day: date,
  upload: 900000000,
  model: 300000000,
  preview: 100000000,
  download: 100000000,
  settled: false,
  charged_quota: 0,
}
function mount(admin: boolean) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MediaLibrary admin={admin} />
    </QueryClientProvider>
  )
}
test('fractional outbound traffic excludes uploaded bytes and adds to the chosen term', () => {
  expect(outbound(daily)).toBe(GB / 2)
  expect(price(0, 1, 0.5)).toBe(0.075)
  expect(price(2, 1, 20)).toBe(33)
  expect(price(2, 12)).toBe(360)
})
test('empty library still allows reviewing usage and leaves purchase unconfirmed', async () => {
  const user = userEvent.setup()
  vi.mocked(api.get).mockResolvedValue({
    data: {
      total: 0,
      now: 1,
      today: date,
      items: [],
      usage: [],
      days: [daily],
      grants: [],
      models: ['happywan'],
    },
  })
  mount(false)
  expect(await screen.findByText('No matching assets')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Usage and billing' }))
  expect(await screen.findByText(date)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Buy storage' }))
  expect(screen.getByRole('alertdialog')).toBeVisible()
  expect(api.post).not.toHaveBeenCalled()
})
test('admin asset list has no preview, destructive or purchase controls', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: {
      total: 1,
      now: 1,
      today: date,
      totals: [],
      items: [
        {
          id: 'img_x',
          filename: 'test.png',
          user_id: 31,
          provider: 'oss',
          type: 'image',
          grant_id: 8,
          size: 5000,
          status: 'ready',
          expires_at: 100000,
          created_at: 5,
        },
      ],
    },
  })
  mount(true)
  expect(await screen.findByText('test.png')).toBeVisible()
  expect(
    screen.queryByRole('button', { name: /Preview|Delete|Buy storage/ })
  ).toBeNull()
})

test('a business error or an empty payment response cannot confirm an order', async () => {
  vi.mocked(api.post).mockResolvedValueOnce({ data: { success: false } })
  await expect(orderSpace(1, 1, 'request-id-0000001')).rejects.toThrow('order')
  vi.mocked(api.post).mockResolvedValueOnce({ data: { id: 2, yuan: 30 } })
  await expect(orderSpace(2, 1, 'request-id-0000002')).resolves.toMatchObject({
    id: 2,
    yuan: 30,
  })
})

test('an empty platform overview never shows a personal storage allowance or a personal traffic bill', async () => {
  vi.mocked(api.get).mockResolvedValueOnce({
    data: { total: 0, items: [], totals: null, now: 1, today: date },
  })
  mount(true)
  expect(await screen.findByText('No matching assets')).toBeVisible()
  expect(screen.getAllByText('Count 0')).toHaveLength(2)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('Today’s outbound traffic')).toBeNull()
})
