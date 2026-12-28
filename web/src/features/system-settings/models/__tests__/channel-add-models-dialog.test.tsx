import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import {
  addChannelPricingModels,
  fetchChannelPricingUpstreamModels,
  getChannelPricing,
  saveChannelPricing,
} from '../../api'
import { ChannelPricingCard } from '../channel-pricing-card'

vi.mock('../../api', () => ({
  getChannelPricing: vi.fn(),
  getSystemOptions: vi.fn(),
  saveChannelPricing: vi.fn(),
  fetchChannelPricingUpstreamModels: vi.fn(),
  addChannelPricingModels: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

it('places Add model left of Upstream channels, auto-fetches registered models while alerting on unregistered IDs, and restricts manual add to system models', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-add-1',
    vendors: [{ id: 4, name: 'Alibaba' }],
    system_models: [
      { model_name: 'doubao-seedance-2.5', vendor_id: 3 },
      { model_name: 'happywan', vendor_id: 4 },
      { model_name: 'wan3.0-video', vendor_id: 4 },
    ],
    rules: [],
    channels: [
      {
        id: 12,
        name: '浙引元朝',
        status: 1,
        groups: { default: 1 },
        models: [
          {
            id: 1,
            model_name: 'wan3.0-video',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default'],
          },
        ],
      },
      {
        id: 13,
        name: '备用渠道',
        status: 1,
        groups: { default: 1 },
        models: [],
      },
    ],
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)
  vi.mocked(fetchChannelPricingUpstreamModels).mockResolvedValue({
    channel_id: 12,
    upstream_models: [
      'happywan',
      'wan3.0-video',
      'deepseek-v4-1-flash-261214',
    ],
    addable_models: ['happywan'],
    already_mounted_models: ['wan3.0-video'],
    unregistered_models: ['deepseek-v4-1-flash-261214'],
  })
  vi.mocked(addChannelPricingModels).mockImplementation(
    async (channelId, models) => ({
      channel_id: channelId,
      added_models: models,
      already_mounted_models: [],
      unregistered_models: [],
    })
  )

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const sheet12 = await screen.findByRole('region', { name: '#12 浙引元朝' })
  fireEvent.click(within(sheet12).getByRole('button', { name: 'Expand' }))

  // Verify "Add model" button sits immediately to the left of "Upstream channels"
  const addModelBtn = within(sheet12).getByRole('button', { name: 'Add model' })
  const upstreamChannelsBtn = within(sheet12).getByRole('button', {
    name: /Upstream channels/i,
  })
  expect(
    addModelBtn.compareDocumentPosition(upstreamChannelsBtn) &
      Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy()

  // Open the two-tab Add model dialog
  fireEvent.click(addModelBtn)
  const dialog = await screen.findByRole('dialog')
  expect(
    within(dialog).getByRole('tab', { name: 'Auto-fetch models' })
  ).toBeVisible()
  expect(
    within(dialog).getByRole('tab', { name: 'Manually add models' })
  ).toBeVisible()

  // Tab 1: Auto-fetch & add adds ONLY registered "happywan" and keeps dialog open alerting about unregistered "deepseek-v4-1-flash-261214"
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Auto-fetch & add' })
  )
  await waitFor(() =>
    expect(fetchChannelPricingUpstreamModels).toHaveBeenCalledWith(12)
  )
  await waitFor(() =>
    expect(addChannelPricingModels).toHaveBeenCalledWith(12, ['happywan'])
  )

  const unregisteredAlert = await within(dialog).findByTestId(
    'unregistered-models-alert'
  )
  expect(unregisteredAlert).toHaveTextContent('deepseek-v4-1-flash-261214')

  // Tab 2: Switch to Manually add models -> only system_models are listed; unregistered search cannot be added
  fireEvent.click(
    within(dialog).getByRole('tab', { name: 'Manually add models' })
  )
  const searchInput = await within(dialog).findByLabelText(
    'Search registered system models'
  )
  fireEvent.change(searchInput, { target: { value: 'brand-new-unregistered' } })
  expect(
    within(dialog).getByText(
      /Model "brand-new-unregistered" is not registered in the system and cannot be added/i
    )
  ).toBeVisible()
  expect(
    within(dialog).getByRole('button', { name: /Add selected models/i })
  ).toBeDisabled()

  // Clear search, select registered "doubao-seedance-2.5", and confirm manual add
  fireEvent.change(searchInput, { target: { value: '' } })
  expect(
    within(dialog).getByRole('checkbox', { name: /^wan3\.0-video/ })
  ).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(
    within(dialog).getByRole('checkbox', { name: /^doubao-seedance-2\.5/ })
  )
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Add selected models (1)' })
  )

  await waitFor(() =>
    expect(addChannelPricingModels).toHaveBeenCalledWith(12, [
      'doubao-seedance-2.5',
    ])
  )
  client.clear()
})
