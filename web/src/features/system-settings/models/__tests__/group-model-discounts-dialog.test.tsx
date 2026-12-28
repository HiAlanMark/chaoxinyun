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
  getChannelPricing,
  saveChannelPricing,
  type ChannelPricingData,
} from '../../api'
import { buildGroupModelDiscountRows } from '../channel-pricing-helpers'
import { SimpleGroupManagerCard } from '../simple-group-manager-card'

vi.mock('../../api', () => ({
  getChannelPricing: vi.fn(),
  getSystemOptions: vi.fn(),
  saveChannelPricing: vi.fn(),
  updateSystemOption: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

const samplePricingData: ChannelPricingData = {
  exchange: 1,
  revision: 'rev-1',
  rules: [
    {
      channel_id: 3,
      label: 'Yike Interface',
    },
    {
      channel_id: 8,
      label: 'Kehui Interface',
      allowed_groups: ['default'],
    },
    {
      channel_id: 12,
      label: 'Zheyin Yuanchao',
      group_model_ratios: {
        VIP2: { 'wan3.0-video': 0.7 },
      },
    },
  ],
  channels: [
    {
      id: 12,
      name: '浙引元朝',
      status: 1,
      groups: { default: 1, VIP2: 0.85, WLGroup: 1 },
      models: [
        {
          id: 101,
          model_name: 'wan3.0-video',
          model_price: 10,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
        {
          id: 102,
          model_name: 'doubao-seedance-2.0',
          model_price: 20,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
      ],
    },
    {
      id: 3,
      name: '一刻 AI',
      status: 1,
      groups: { default: 1, VIP2: 0.85, WLGroup: 1 },
      models: [
        {
          id: 103,
          model_name: 'wan3.0-video',
          model_price: 10,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
        {
          id: 104,
          model_name: 'doubao-seedance-2.0',
          model_price: 20,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
      ],
    },
    {
      id: 8,
      name: '科汇',
      status: 1,
      groups: { default: 1, VIP2: 0.85, WLGroup: 1 },
      models: [
        {
          id: 105,
          model_name: 'kling-v3',
          model_price: 15,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
        {
          id: 106,
          model_name: 'doubao-seedance-2.0',
          model_price: 20,
          quota_type: 1,
          model_ratio: 0,
          completion_ratio: 0,
          enable_groups: ['default', 'VIP2'],
        },
      ],
    },
  ],
}

it('sorts interface + model rows so identical models are grouped adjacently ordered by passage id', () => {
  const ruleMap = new Map(
    samplePricingData.rules.map((r) => [r.channel_id, r])
  )
  const rows = buildGroupModelDiscountRows(
    samplePricingData.channels,
    ruleMap,
    {}
  )

  expect(rows.map((r) => `${r.channel.id}:${r.model.model_name}`)).toEqual([
    '3:doubao-seedance-2.0',
    '8:doubao-seedance-2.0',
    '12:doubao-seedance-2.0',
    '8:kling-v3',
    '3:wan3.0-video',
    '12:wan3.0-video',
  ])
  expect(rows[0].isFirstOfModel).toBe(true)
  expect(rows[0].modelRowSpanCount).toBe(3)
  expect(rows[1].isFirstOfModel).toBe(false)
  expect(rows[2].isFirstOfModel).toBe(false)
  expect(rows[3].isFirstOfModel).toBe(true)
  expect(rows[3].modelRowSpanCount).toBe(1)
  expect(rows[4].isFirstOfModel).toBe(true)
  expect(rows[4].modelRowSpanCount).toBe(2)
})

it('opens all-model discount details from the Actions column Details button, keeps same-model rows adjacent, syncs same-model discounts, and saves safely', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  let revCounter = 1
  vi.mocked(getChannelPricing).mockImplementation(async () => ({
    ...samplePricingData,
    revision: `rev-${revCounter}`,
  }))
  vi.mocked(saveChannelPricing).mockImplementation(async () => {
    revCounter += 1
  })

  render(
    <QueryClientProvider client={client}>
      <SimpleGroupManagerCard
        groupRatioJson='{"default":1,"VIP2":0.85,"WLGroup":1}'
        userUsableGroupsJson='{"default":"标准用户组"}'
        restrictedGroupsJson='["WLGroup"]'
      />
    </QueryClientProvider>
  )

  expect(await screen.findByText('VIP2')).toBeVisible()
  await waitFor(() => expect(getChannelPricing).toHaveBeenCalled())

  const vipRow = screen.getByText('VIP2').closest('tr')
  expect(vipRow).not.toBeNull()
  const detailsBtn = within(vipRow as HTMLElement).getByRole('button', {
    name: 'Details',
  })
  expect(detailsBtn).toBeEnabled()
  fireEvent.click(detailsBtn)

  const dialog = await screen.findByRole('dialog')
  expect(
    within(dialog).getByText(/All-model discount details · VIP2/)
  ).toBeVisible()

  // Verify table rows in DOM order keep identical models strictly adjacent
  const renderedRows = within(dialog).getAllByTestId(/^group-model-row-/)
  expect(renderedRows.map((el) => el.getAttribute('data-testid'))).toEqual([
    'group-model-row-3-doubao-seedance-2.0',
    'group-model-row-8-doubao-seedance-2.0',
    'group-model-row-12-doubao-seedance-2.0',
    'group-model-row-8-kling-v3',
    'group-model-row-3-wan3.0-video',
    'group-model-row-12-wan3.0-video',
  ])

  // Edit #3 doubao-seedance-2.0 to 75% and sync to all adjacent doubao-seedance-2.0 rows (#3, #8, #12)
  const row3Input = within(dialog).getByLabelText(
    '#3 doubao-seedance-2.0 VIP2 Model rate (%)'
  )
  fireEvent.change(row3Input, { target: { value: '75' } })

  const row3El = within(dialog).getByTestId(
    'group-model-row-3-doubao-seedance-2.0'
  )
  fireEvent.click(
    within(row3El).getByRole('button', { name: 'Sync same model' })
  )

  expect(
    within(dialog).getByLabelText('#8 doubao-seedance-2.0 VIP2 Model rate (%)')
  ).toHaveValue(75)
  expect(
    within(dialog).getByLabelText('#12 doubao-seedance-2.0 VIP2 Model rate (%)')
  ).toHaveValue(75)

  // Save all 3 modified passages (#3, #8, #12); note #8 had allowed_groups=['default'], so kling-v3 on #8 stays disabled for VIP2!
  fireEvent.click(
    within(dialog).getByRole('button', { name: /Save changes/i })
  )

  await waitFor(() => expect(saveChannelPricing).toHaveBeenCalledTimes(3))

  const savedCalls = vi.mocked(saveChannelPricing).mock.calls
  const savedCh8 = savedCalls.find(([r]) => r.channel_id === 8)?.[0]
  expect(savedCh8).toMatchObject({
    channel_id: 8,
    allowed_groups: ['VIP2', 'default'],
    group_disabled_models: { VIP2: ['kling-v3'] },
    group_model_ratios: { VIP2: { 'doubao-seedance-2.0': 0.75 } },
  })

  const savedCh12 = savedCalls.find(([r]) => r.channel_id === 12)?.[0]
  expect(savedCh12).toMatchObject({
    channel_id: 12,
    group_model_ratios: {
      VIP2: {
        'wan3.0-video': 0.7,
        'doubao-seedance-2.0': 0.75,
      },
    },
  })

  client.clear()
})
