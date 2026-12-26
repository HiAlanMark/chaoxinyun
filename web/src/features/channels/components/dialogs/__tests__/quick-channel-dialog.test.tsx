/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import {
  getChannelPricing,
  saveChannelPricing,
} from '@/features/system-settings/api'
import { getGroups } from '@/features/users/api'
import { useAuthStore } from '@/stores/auth-store'

import { createChannel, getChannelDefaultBaseURLs } from '../../../api'
import { QuickChannelDialog } from '../quick-channel-dialog'

vi.mock('../../../api', () => ({
  createChannel: vi.fn(),
  getChannelDefaultBaseURLs: vi.fn(),
}))

vi.mock('@/features/users/api', () => ({
  getGroups: vi.fn(),
}))

vi.mock('@/features/system-settings/api', () => ({
  getChannelPricing: vi.fn(),
  saveChannelPricing: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  useAuthStore.getState().auth.setUser({ id: 1, username: 'root', role: 100 })
})

afterEach(() => {
  useAuthStore.getState().auth.reset()
})

it('creates a multi-key polling upstream and bundles it directly into an existing passage', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelDefaultBaseURLs).mockResolvedValue({
    17: 'https://dashscope.aliyuncs.com',
  })
  vi.mocked(getGroups).mockResolvedValue({
    success: true,
    data: ['default', 'vip'],
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-q1',
    rules: [{ channel_id: 10, label: '阿里百炼精品通道' }],
    channels: [
      {
        id: 10,
        name: 'Bailian-1',
        groups: { default: 1, vip: 0.85 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'qwen-max',
            quota_type: 0,
            model_ratio: 1,
            model_price: 0,
            completion_ratio: 1,
            enable_groups: ['default', 'vip'],
          },
        ],
      },
    ],
  })
  vi.mocked(createChannel).mockResolvedValue({
    success: true,
    data: { ids: [88] },
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  const onOpenChange = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <QuickChannelDialog
        open
        onOpenChange={onOpenChange}
        onSwitchAdvanced={() => {}}
      />
    </QueryClientProvider>
  )

  const passageSelect = await screen.findByLabelText('Assign to passage')
  fireEvent.change(screen.getByLabelText('Provider remark name'), {
    target: { value: '阿里百炼-备用2' },
  })
  fireEvent.change(screen.getByLabelText('Protocol type'), {
    target: { value: '17' },
  })
  fireEvent.change(passageSelect, { target: { value: '10' } })
  // Auto-inherited qwen-max from passage #10!
  expect(screen.getByLabelText('Supported models')).toHaveValue('qwen-max')

  fireEvent.change(screen.getByLabelText('API Key'), {
    target: { value: 'sk-key-1\nsk-key-2' },
  })
  expect(screen.getByText('2 keys polling')).toBeVisible()

  fireEvent.click(
    screen.getByRole('button', { name: 'Create & enable upstream' })
  )

  await waitFor(() =>
    expect(createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'multi_to_single',
        multi_key_mode: 'polling',
        channel: expect.objectContaining({
          name: '阿里百炼-备用2',
          type: 17,
          key: 'sk-key-1\nsk-key-2',
          models: 'qwen-max',
          group: 'default,vip',
          status: 1,
        }),
      })
    )
  )
  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 10,
        channel_ids: [10, 88],
        label: '阿里百炼精品通道',
      }),
      'rev-q1'
    )
  )
  expect(onOpenChange).toHaveBeenCalledWith(false)
  client.clear()
})
