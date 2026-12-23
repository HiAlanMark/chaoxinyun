import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { getChannelPricing, saveChannelPricing } from '../../api'
import { ChannelPricingCard } from '../channel-pricing-card'

vi.mock('../../api', () => ({
  getChannelPricing: vi.fn(),
  saveChannelPricing: vi.fn(),
}))
it('previews overrides and preserves other groups when confirming a channel', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 8,
    revision: 'r1',
    rules: [{ channel_id: 1, group_ratios: { vip: 0.5 } }],
    channels: [
      {
        id: 1,
        name: 'Route A',
        groups: { default: 1, vip: 0.9 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'sample',
            model_price: 0.25,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default'],
          },
        ],
      },
    ],
  })
  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )
  expect(await screen.findAllByText('¥2')).toHaveLength(3)
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  change('User group', 'vip')
  expect(screen.getByText('¥1')).toBeVisible()
  change('User group', 'default')
  change('Channel tariff (%)', '60')
  change('Channel rate (%)', '80')
  expect(screen.getByText('¥0.96')).toBeVisible()
  change('sample Model tariff (%)', '120')
  expect(screen.getByText('¥1.92')).toBeVisible()
  change('sample Model rate (%)', '70')
  expect(screen.getByText('¥1.68')).toBeVisible()
  change('sample Model tariff (%)', '')
  expect(screen.getByText('¥0.84')).toBeVisible()
  change('Channel tariff (%)', '')
  change('sample Model rate (%)', '60')
  expect(screen.getByText('¥1.2')).toBeVisible()
  fireEvent.click(screen.getByText('Set a fixed price'))
  change('sample ¥', '5')
  expect(screen.getByText('¥3')).toBeVisible()
  change('sample Model rate (%)', '0')
  expect(screen.getByText('¥0')).toBeVisible()
  change('sample Model rate (%)', '')
  expect(screen.getByText('¥4')).toBeVisible()
  change('Channel rate (%)', '101')
  expect(screen.getByText('Save changes')).toBeDisabled()
  change('Channel rate (%)', '80')
  fireEvent.click(screen.getByText('Save changes'))
  expect(saveChannelPricing).not.toHaveBeenCalled()
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)
  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 1,
        group_ratios: { vip: 0.5, default: 0.8 },
        bases: { sample: { request_cny: 5 } },
      }),
      'r1'
    )
  )
  client.clear()
})
