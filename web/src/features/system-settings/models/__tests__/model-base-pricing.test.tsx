import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { ModelPricingConfig } from '@/features/model-pricing/api'
import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { ModelBasePricingCard } from '../model-base-pricing-card'

beforeEach(() => {
  useAuthStore.setState((state) => ({
    auth: {
      ...state.auth,
      user: {
        id: 1,
        username: 'root',
        display_name: 'Root',
        role: ROLE.SUPER_ADMIN,
        status: 1,
        email: '',
        quota: 0,
        used_quota: 0,
        request_count: 0,
        group: 'default',
        aff_code: '',
        aff_count: 0,
        aff_quota: 0,
        aff_history_quota: 0,
        inviter_id: 0,
      },
    },
  }))
})

afterEach(() => {
  vi.restoreAllMocks()
})

it('groups online models into RMB spreadsheet tables, hides unused presets by default, and syncs multi-plugin & model expressions on save', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const mockConfig: ModelPricingConfig = {
    empty_version: 'v0',
    entries: [
      {
        model_name: 'happywan',
        version: 'v-happy',
        effective: {},
        configured: {
          'billing_setting.billing_mode': 'tiered_expr',
          'billing_setting.billing_expr':
            'u("resolution") == "480P" ? tier("480P", u("input_video_seconds") * 0.3 + u("output_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("input_video_seconds") * 0.6 + u("output_seconds") * 0.6) : tier("1080P", u("input_video_seconds") * 1.2 + u("output_seconds") * 1.2)',
          'billing_setting.plugin_billing_expr': {
            'cxy-video':
              'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.3 + u("input_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6 + u("input_seconds") * 0.6) : tier("1080P", u("seconds") * 1.2 + u("input_seconds") * 1.2)',
          },
        },
      },
      {
        model_name: 'doubao-seedance-2-5-260628',
        version: 'v-seedance',
        effective: {},
        configured: {
          'billing_setting.billing_mode': 'tiered_expr',
          'billing_setting.billing_expr':
            'u("resolution") == "480p" && u("video_input") == "none" ? tier("480p·none", u("tokens") * 70 / 1000000) : tier("480p·video", u("tokens") * 42 / 1000000)',
          'billing_setting.plugin_billing_expr': {
            'cxy-video':
              'u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 70 / 1000000) : tier("480P-video", u("tokens") * 42 / 1000000)',
          },
        },
      },
      {
        model_name: 'happywan-prime',
        version: 'v-happy-prime',
        effective: {},
        configured: {
          'billing_setting.billing_mode': 'tiered_expr',
          'billing_setting.billing_expr':
            'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.3 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)',
          'billing_setting.plugin_billing_expr': {
            'cxy-video':
              'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.3 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)',
          },
        },
      },
      {
        model_name: 'MiniMax-H3',
        version: 'v-h3',
        effective: {},
        configured: {
          'billing_setting.billing_mode': 'tiered_expr',
          'billing_setting.billing_expr':
            'tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.2)',
          'billing_setting.plugin_billing_expr': {
            'cxy-video':
              'tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.2)',
          },
        },
      },
      {
        model_name: 'qwen-image-3.0',
        version: 'v-qwen-img',
        effective: {},
        configured: {
          'billing_setting.plugin_billing_expr': {
            yike: 'tier("base", u("image_count") * 0.18 + u("input_images") * 0.02)',
          },
        },
      },
    ],
    options: {
      ModelPrice: '{}',
      ModelRatio: JSON.stringify({ 'BLOOMZ-7B': 0.27 }),
      CompletionRatio: '{}',
      CacheRatio: '{}',
      CreateCacheRatio: '{}',
      ImageRatio: '{}',
      AudioRatio: '{}',
      AudioCompletionRatio: '{}',
      'billing_setting.billing_mode': JSON.stringify({
        happywan: 'tiered_expr',
        'happywan-prime': 'tiered_expr',
        'MiniMax-H3': 'tiered_expr',
        'doubao-seedance-2-5-260628': 'tiered_expr',
      }),
      'billing_setting.billing_expr': JSON.stringify({
        happywan:
          'u("resolution") == "480P" ? tier("480P", u("input_video_seconds") * 0.3 + u("output_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("input_video_seconds") * 0.6 + u("output_seconds") * 0.6) : tier("1080P", u("input_video_seconds") * 1.2 + u("output_seconds") * 1.2)',
        'happywan-prime':
          'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.3 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)',
        'MiniMax-H3':
          'tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.2)',
        'doubao-seedance-2-5-260628':
          'u("resolution") == "480p" && u("video_input") == "none" ? tier("480p·none", u("tokens") * 70 / 1000000) : tier("480p·video", u("tokens") * 42 / 1000000)',
      }),
      'billing_setting.plugin_billing_expr': JSON.stringify({
        'cxy-video::happywan':
          'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.3 + u("input_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6 + u("input_seconds") * 0.6) : tier("1080P", u("seconds") * 1.2 + u("input_seconds") * 1.2)',
        'cxy-video::happywan-prime':
          'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.3 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)',
        'cxy-video::MiniMax-H3':
          'tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.2)',
        'cxy-video::doubao-seedance-2-5-260628':
          'u("resolution") == "480P" && u("video_input") == false ? tier("480P-text", u("tokens") * 70 / 1000000) : tier("480P-video", u("tokens") * 42 / 1000000)',
        'yike::qwen-image-3.0':
          'tier("base", u("image_count") * 0.18 + u("input_images") * 0.02)',
      }),
    },
  }

  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url.includes('/api/option/model_pricing')) {
      return { data: { success: true, data: mockConfig } }
    }
    if (url.includes('/api/option/channel_pricing')) {
      return {
        data: {
          success: true,
          data: {
            exchange: 1,
            revision: 'r1',
            rules: [],
            channels: [
              {
                id: 2,
                name: 'Alibaba Bailian',
                status: 1,
                groups: { default: 1 },
                models: [
                  {
                    id: 1,
                    model_name: 'happywan',
                    quota_type: 0,
                    model_ratio: 0,
                    completion_ratio: 0,
                    enable_groups: ['default'],
                  },
                  {
                    id: 4,
                    model_name: 'happywan-prime',
                    quota_type: 0,
                    model_ratio: 0,
                    completion_ratio: 0,
                    enable_groups: ['default'],
                  },
                  {
                    id: 5,
                    model_name: 'MiniMax-H3',
                    quota_type: 0,
                    model_ratio: 0,
                    completion_ratio: 0,
                    enable_groups: ['default'],
                  },
                ],
              },
              {
                id: 3,
                name: 'Yike AI',
                status: 1,
                groups: { default: 1 },
                models: [
                  {
                    id: 2,
                    model_name: 'qwen-image-3.0',
                    quota_type: 0,
                    model_ratio: 0,
                    completion_ratio: 0,
                    enable_groups: ['default'],
                  },
                ],
              },
              {
                id: 11,
                name: 'Hangzhou Telecom',
                status: 1,
                groups: { default: 1 },
                models: [
                  {
                    id: 3,
                    model_name: 'doubao-seedance-2-5-260628',
                    quota_type: 0,
                    model_ratio: 0,
                    completion_ratio: 0,
                    enable_groups: ['default'],
                  },
                ],
              },
            ],
          },
        },
      }
    }
    return { data: { success: true, data: {} } }
  })

  const patchSpy = vi
    .spyOn(api, 'patch')
    .mockResolvedValue({ data: { success: true } })

  render(
    <QueryClientProvider client={client}>
      <ModelBasePricingCard />
    </QueryClientProvider>
  )

  expect(await screen.findByText('happywan')).toBeVisible()
  expect(screen.getByText('doubao-seedance-2-5-260628')).toBeVisible()
  expect(screen.getByText('qwen-image-3.0')).toBeVisible()
  expect(screen.queryByText('BLOOMZ-7B')).toBeNull()

  fireEvent.change(screen.getByLabelText('happywan 720P'), {
    target: { value: '0.55' },
  })
  fireEvent.change(screen.getByLabelText('happywan-prime 4K'), {
    target: { value: '3.2' },
  })
  fireEvent.change(
    screen.getByLabelText('MiniMax-H3 Excess input image (CNY/img, >5)'),
    { target: { value: '0.25' } }
  )
  fireEvent.change(
    screen.getByLabelText('doubao-seedance-2-5-260628 480P standard'),
    { target: { value: '65' } }
  )
  fireEvent.change(
    screen.getByLabelText('qwen-image-3.0 Official unit price (CNY)'),
    { target: { value: '0.15' } }
  )

  fireEvent.click(screen.getByRole('button', { name: /Save model prices/i }))
  expect(patchSpy).not.toHaveBeenCalled()

  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() => expect(patchSpy).toHaveBeenCalledTimes(1))
  expect(patchSpy).toHaveBeenCalledWith(
    '/api/option/model_pricing',
    expect.objectContaining({
      changes: expect.arrayContaining([
        expect.objectContaining({
          model_name: 'happywan',
          expected_version: 'v-happy',
          pricing: expect.objectContaining({
            'billing_setting.billing_expr': expect.stringContaining(
              'u("output_seconds") * 0.55 + u("input_video_seconds") * 0.6'
            ),
            'billing_setting.plugin_billing_expr': expect.objectContaining({
              'cxy-video': expect.stringContaining(
                'u("seconds") * 0.55 + u("input_seconds") * 0.6'
              ),
            }),
          }),
        }),
        expect.objectContaining({
          model_name: 'happywan-prime',
          expected_version: 'v-happy-prime',
          pricing: expect.objectContaining({
            'billing_setting.plugin_billing_expr': expect.objectContaining({
              'cxy-video':
                'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.45 + u("input_seconds") * 0.27) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.9 + u("input_seconds") * 0.54) : u("resolution") == "1080P" ? tier("1080P", u("seconds") * 1.8 + u("input_seconds") * 1.08) : u("resolution") == "4K" ? tier("4K", u("seconds") * 3.2 + u("input_seconds") * 1.98) : tier("4K HDR", u("seconds") * 3.8 + u("input_seconds") * 1.98)',
            }),
          }),
        }),
        expect.objectContaining({
          model_name: 'MiniMax-H3',
          expected_version: 'v-h3',
          pricing: expect.objectContaining({
            'billing_setting.plugin_billing_expr': expect.objectContaining({
              'cxy-video':
                'tier("base", u("seconds") * 0.5 + u("input_seconds") * 0.5 + u("input_images") * 0.25)',
            }),
          }),
        }),
        expect.objectContaining({
          model_name: 'doubao-seedance-2-5-260628',
          expected_version: 'v-seedance',
          pricing: expect.objectContaining({
            'billing_setting.billing_expr': expect.stringContaining(
              'tier("480p·none", u("tokens") * 65 / 1000000)'
            ),
            'billing_setting.plugin_billing_expr': expect.objectContaining({
              'cxy-video': expect.stringContaining(
                'tier("480P-text", u("tokens") * 65 / 1000000)'
              ),
            }),
          }),
        }),
        expect.objectContaining({
          model_name: 'qwen-image-3.0',
          expected_version: 'v-qwen-img',
          pricing: expect.objectContaining({
            'billing_setting.plugin_billing_expr': {
              yike: 'tier("base", u("image_count") * 0.15 + u("input_images") * 0.02)',
            },
          }),
        }),
      ]),
    })
  )

  client.clear()
})
