import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { useAuthStore } from '@/stores/auth-store'
import {
  useSystemConfigStore,
  yuanCurrency,
} from '@/stores/system-config-store'

import { getPricing } from '../api'
import { PublicModelDetails } from '../detail-page'
import { Pricing } from '../index'
import type { PricingData } from '../types'

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useParams: () => ({ modelId: 'example' }),
  useSearch: () => ({ group: 'cheap' }),
}))
vi.mock('@/features/chaoxinyun/navigation', () => ({
  Navigation: () => null,
  SiteFooter: () => null,
}))
vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: { price: 4, usd_exchange_rate: 8 } }),
}))
vi.mock('../components/model-details-performance', () => ({
  ModelDetailsPerformance: () => null,
}))
vi.mock('../components/model-details-api', () => ({
  ModelDetailsApi: () => null,
}))
vi.mock('../components/model-details', () => ({
  ModelBackendQuickStats: () => null,
  ModelBackendSignalsSection: () => null,
  GroupPricingSection: () => null,
}))
vi.mock('../api', () => ({ getPricing: vi.fn() }))

const originalCurrency = useSystemConfigStore.getState().config.currency
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
})
function response(group = 'default'): PricingData {
  return {
    success: true,
    pricing_group: group,
    vendors: [],
    auto_groups: [],
    supported_endpoint: {},
    usable_group: {},
    group_ratio: { default: 1, premium: 0.5, cheap: 0.1 },
    data: [
      {
        id: 1,
        model_name: 'example',
        quota_type: 0,
        model_ratio: 0.5,
        completion_ratio: 2,
        cache_ratio: 0.25,
        enable_groups: ['default', 'premium', 'cheap'],
      },
    ],
  }
}
function show(Page: typeof Pricing) {
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...yuanCurrency(), usdExchangeRate: 8 } })
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>
  )
}
afterEach(() => {
  client.clear()
  useAuthStore.getState().auth.setUser(null)
  useSystemConfigStore.getState().setConfig({ currency: originalCurrency })
  vi.resetAllMocks()
})
it('shows the full input and output range for a context-tiered model', async () => {
  const data = response('premium')
  data.data[0] = {
    ...data.data[0],
    billing_mode: 'tiered_expr',
    billing_expr:
      'len <= 524288 ? tier("standard", p * 1 + c * 4) : tier("long", p * 2 + c * 8)',
  }
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByText('¥4 – ¥8')).toBeVisible()
  expect(table.getByText('¥16 – ¥32')).toBeVisible()
})

it('shows actual task unit prices for the active group and links to encoded provider IDs', async () => {
  const data = response('premium')
  data.data[0] = {
    ...data.data[0],
    model_name: 'vendor/video-01',
    billing_mode: 'tiered_expr',
    billing_expr: 'tier("base", u("seconds") * 0.125)',
    billing_usage_schema: {
      seconds: {
        type: 'number',
        unit: 'second',
        description: { en: 'Output' },
      },
    },
  }
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByRole('link', { name: 'vendor/video-01' })).toHaveAttribute(
    'href',
    '/pricing/vendor%2Fvideo-01'
  )
  expect(table.getByText(/¥0\.5/)).toBeVisible()
})

it('uses only the viewer quote for unit prices, cache and estimates across sign-in and sign-out', async () => {
  const user = userEvent.setup()
  vi.mocked(getPricing)
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response('premium'))
  show(PublicModelDetails)
  const quote = () =>
    within(screen.getByRole('region', { name: 'Model pricing' }))
  await screen.findByRole('heading', { name: /Default user group/ })
  expect(quote().getByText('¥8')).toBeVisible()
  expect(quote().getByText('¥16')).toBeVisible()
  expect(quote().getByText('¥2')).toBeVisible()
  expect(screen.getByText('¥12')).toBeVisible()
  expect(screen.queryByText('Base Price')).not.toBeInTheDocument()
  expect(screen.queryByText(/cheap/)).not.toBeInTheDocument()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  act(() =>
    useAuthStore
      .getState()
      .auth.setUser({ id: 7, username: 'viewer', role: 1, group: 'premium' })
  )
  await screen.findByRole('heading', { name: /premium/ })
  expect(quote().getByText('¥4')).toBeVisible()
  expect(quote().getByText('¥8')).toBeVisible()
  expect(quote().getByText('¥1')).toBeVisible()
  expect(screen.getByText('¥6')).toBeVisible()
  await user.click(screen.getByRole('button', { name: '1K' }))
  expect(quote().getByText('¥0.004')).toBeVisible()
  expect(screen.getByText('¥6')).toBeVisible()
  act(() => useAuthStore.getState().auth.setUser(null))
  expect(await screen.findByText('¥12')).toBeVisible()
  expect(screen.queryByText(/premium/)).not.toBeInTheDocument()
})
it('does not offer a quote or estimate from another group', async () => {
  vi.mocked(getPricing).mockResolvedValue(response('other'))
  show(PublicModelDetails)
  expect(
    await screen.findByText('No price available for this group.')
  ).toBeVisible()
  expect(screen.queryByText('Estimated cost')).not.toBeInTheDocument()
})
it('ignores old group filters on the price list and in detail links', async () => {
  vi.mocked(getPricing).mockResolvedValue(response())
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByText('¥8')).toBeVisible()
  expect(table.getByRole('link', { name: 'example' })).toHaveAttribute(
    'href',
    '/pricing/example'
  )
  expect(screen.getByText('¥12')).toBeVisible()
})
