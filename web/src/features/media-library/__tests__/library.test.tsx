import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { outbound, price, GB, orderSpace } from '../api'
import { MediaLibrary } from '../index'
import { MediaPricing } from '../pricing'

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
}))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (s: { auth: { user: { id: number } } }) => unknown) =>
    select({ auth: { user: { id: 61 } } }),
}))
const date = '2026-01-01'
const rates = { revision: 0, storage_fen: 15, off_peak_fen: 25, peak_fen: 50 }
const daily = {
  amount_cny: '0.175',
  off_peak: 300000000,
  peak: 200000000,
  legacy_bytes: 0,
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
  expect(price(rates, 0, 1, 0.5)).toBe(0.125)
  expect(price(rates, 2, 1, 5, 15)).toBe(38.75)
  expect(price(rates, 2, 12)).toBe(360)
})
test('empty library still allows reviewing usage and leaves purchase unconfirmed', async () => {
  const user = userEvent.setup()
  vi.mocked(api.get).mockResolvedValue({
    data: {
      rates,
      total: 0,
      now: 1,
      today: date,
      items: [],
      usage: [],
      days: [daily],
      grants: [],
      providers: ['oss'],
    },
  })
  mount(false)
  expect(await screen.findByText('No matching assets')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'Usage and billing' }))
  expect(await screen.findByText(date)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Buy storage' }))
  expect(
    screen.queryByRole('tab', { name: 'Traffic reconciliation' })
  ).toBeNull()
  expect(screen.getByRole('alertdialog')).toBeVisible()
  expect(api.post).not.toHaveBeenCalled()
})
test('admin asset list has no preview, destructive or purchase controls', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: {
      rates,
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
  await expect(orderSpace(rates, 1, 1, 'request-id-0000001')).rejects.toThrow(
    'order'
  )
  vi.mocked(api.post).mockResolvedValueOnce({ data: { id: 2, yuan: 30 } })
  await expect(
    orderSpace(rates, 2, 1, 'request-id-0000002')
  ).resolves.toMatchObject({
    id: 2,
    yuan: 30,
  })
})

test('an empty platform overview never shows a personal storage allowance or a personal traffic bill', async () => {
  vi.mocked(api.get).mockResolvedValueOnce({
    data: { rates, total: 0, items: [], totals: null, now: 1, today: date },
  })
  mount(true)
  expect(await screen.findByText('No matching assets')).toBeVisible()
  expect(screen.getAllByText('Count 0')).toHaveLength(2)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText('Today’s outbound traffic')).toBeNull()
})

test('a bill date shows the actual file transfers and can filter by asset ID', async () => {
  const user = userEvent.setup()
  vi.mocked(api.get)
    .mockResolvedValueOnce({
      data: { rates, total: 0, items: [], now: 1, today: date, days: [daily] },
    })
    .mockResolvedValue({
      data: {
        items: [
          {
            asset_id: 'vid_clip',
            filename: 'example.mp4',
            id: 'read-1',
            purpose: 'model',
            rate_fen: 25,
            started_at: 1,
            bytes: 300000000,
            amount_cny: '0.075',
          },
        ],
        more: false,
        bytes: 300000000,
        amount_cny: '0.075',
      },
    })
  mount(false)
  await user.click(
    await screen.findByRole('tab', { name: 'Usage and billing' })
  )
  await user.click(screen.getByRole('button', { name: date }))
  await user.click(await screen.findByRole('button', { name: 'example.mp4' }))
  expect(api.get).toHaveBeenLastCalledWith(
    '/api/user/media-traffic',
    expect.objectContaining({
      params: expect.objectContaining({ day: date, asset_id: 'vid_clip' }),
    })
  )
  expect(screen.getByRole('textbox', { name: 'Asset ID' })).toHaveValue(
    'vid_clip'
  )
})
test('pricing editor rejects fractional fen and requires confirmation before publishing a version', async () => {
  const user = userEvent.setup()
  vi.mocked(api.get).mockResolvedValue({ data: { rates, history: [] } })
  vi.mocked(api.put).mockResolvedValue({
    data: { ...rates, revision: 1, peak_fen: 72 },
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MediaPricing />
    </QueryClientProvider>
  )
  const input = await screen.findByRole('textbox', { name: /^Peak hours/ })
  const save = screen.getByRole('button', { name: 'Save changes' })
  expect(save).toBeDisabled()
  await user.clear(input)
  await user.type(input, '0.723')
  await user.click(save)
  expect(await screen.findByRole('alert')).toBeVisible()
  await user.clear(input)
  await user.type(input, '0.72')
  await user.click(save)
  expect(await screen.findByRole('alertdialog')).toBeVisible()
  expect(api.put).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(api.put).toHaveBeenCalledWith('/api/operations/media-prices', {
    ...rates,
    peak_fen: 72,
  })
})

test('cloud reconciliation is read-only, warns about missing logs and separates providers', async () => {
  const user = userEvent.setup()
  const empty = { state: 'active', checked: 1000, last_ok: 1000 }
  vi.mocked(api.get)
    .mockResolvedValueOnce({
      data: { rates, total: 0, today: date, now: 1, totals: [], items: [] },
    })
    .mockResolvedValueOnce({
      data: {
        sync: empty,
        files: 1,
        latest: 1000,
        rejected: 0,
        totals: [
          {
            status: 'matched',
            gateway: 500,
            cloud: 500,
            amount_cny: '0.00000025',
            requests: 1,
          },
        ],
        items: [
          {
            status: 'matched',
            gateway_id: 'gw-one',
            request_id: 'cloud-one',
            started: 1000,
            user_id: 61,
            asset_id: 'img_one',
            gateway: 500,
            cloud: 500,
          },
        ],
        more: false,
      },
    })
    .mockResolvedValueOnce({
      data: {
        sync: { ...empty, state: 'disabled', last_ok: 0 },
        files: 0,
        latest: 0,
        rejected: 0,
        totals: [],
        items: [],
        more: false,
      },
    })
  mount(true)
  await user.click(
    await screen.findByRole('tab', { name: 'Traffic reconciliation' })
  )
  expect(await screen.findByText('cloud-one')).toBeVisible()
  expect(screen.getByText('Log sync active')).toBeVisible()
  await user.click(screen.getByRole('tab', { name: 'TOS' }))
  expect(await screen.findByText('Log delivery is disabled')).toBeVisible()
  expect(screen.getByText(/Automatic check every 15 minutes/)).toBeVisible()
  expect(api.get).toHaveBeenLastCalledWith(
    '/api/operations/media-reconciliation',
    expect.objectContaining({
      params: expect.objectContaining({ provider: 'tos', day: date }),
    })
  )
  expect(screen.queryByText('cloud-one')).toBeNull()
})

test('choose the upload destination directly, check WebM on switches, and submit only the provider', async () => {
  const user = userEvent.setup()
  const data = {
    rates,
    total: 0,
    now: 1,
    today: date,
    items: [],
    providers: ['oss', 'tos'],
  }
  vi.mocked(api.get).mockResolvedValue({ data })
  mount(false)
  await screen.findByText('No matching assets')
  await user.click(screen.getByRole('button', { name: 'Upload media' }))
  const dialog = within(screen.getByRole('alertdialog'))
  const submit = dialog.getByRole('button', { name: 'Upload media' })
  const file = dialog.getByLabelText('Choose file')
  expect(dialog.queryByText('Target model')).toBeNull()
  expect(dialog.getByRole('radio', { name: 'Alibaba Cloud OSS' })).toBeChecked()
  expect(file.getAttribute('accept')).toContain('video/webm')
  await user.upload(
    file,
    new File(['123'], 'test.webm', { type: 'video/webm' })
  )
  expect(submit).toBeEnabled()
  await user.click(dialog.getByRole('radio', { name: 'Volcengine TOS' }))
  expect(file.getAttribute('accept')).not.toContain('video/webm')
  expect(dialog.getByRole('alert')).toBeVisible()
  expect(submit).toBeDisabled()
  await user.upload(file, new File(['123'], 'video.mp4', { type: 'video/mp4' }))
  expect(submit).toBeEnabled()
  vi.mocked(api.post).mockResolvedValueOnce({ data: {} })
  await user.click(submit)
  expect(api.post).toHaveBeenLastCalledWith('/api/user/media', {
    filename: 'video.mp4',
    type: 'video',
    provider: 'tos',
    size: 3,
    content_type: 'video/mp4',
    grant_id: 0,
  })
})
test('only the authorized storage provider is selectable', async () => {
  const user = userEvent.setup()
  vi.mocked(api.get).mockResolvedValue({
    data: {
      rates,
      total: 0,
      now: 1,
      today: date,
      items: [],
      providers: ['tos'],
    },
  })
  mount(false)
  await screen.findByText('No matching assets')
  await user.click(screen.getByRole('button', { name: 'Upload media' }))
  expect(screen.getByRole('radio', { name: 'Volcengine TOS' })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: 'Alibaba Cloud OSS' }))
  expect(screen.getByRole('radio', { name: 'Volcengine TOS' })).toBeChecked()
})
