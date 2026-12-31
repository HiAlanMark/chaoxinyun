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
import type { PricingData, PricingModel } from '../types'

const params = vi.hoisted(() => ({ modelId: 'example', resolution: '' }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useParams: () => params,
  useSearch: () => ({ group: 'cheap', resolution: params.resolution }),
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
vi.mock('../components/model-details', async (original) => ({
  ...(await original<typeof import('../components/model-details')>()),
  ModelBackendQuickStats: () => null,
  ModelBackendSignalsSection: () => null,
}))
vi.mock('@visactor/react-vchart', () => ({ VChart: () => null }))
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
  params.modelId = 'example'
  params.resolution = ''
  client.clear()
  useAuthStore.getState().auth.setUser(null)
  useSystemConfigStore.getState().setConfig({ currency: originalCurrency })
  vi.resetAllMocks()
})
it('offers direct API access without an empty performance pane or raw protocol labels', async () => {
  const data = response()
  params.modelId = 'doubao-seedance-2-0-260128'
  data.data[0].model_name = params.modelId
  data.data[0].supported_endpoint_types = ['openai-video', 'openai-response']
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  await screen.findByRole('heading', { level: 1, name: params.modelId })
  expect(
    screen.queryByRole('tab', { name: 'Performance' })
  ).not.toBeInTheDocument()
  expect(
    screen.queryByText(/openai-video \/ openai-response/)
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('link', { name: 'Playground' })
  ).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'API reference' })).toHaveAttribute(
    'href',
    `/guide/models/${params.modelId}`
  )
})
it('links a chat model to the playground for that exact ID', async () => {
  const data = response()
  data.supported_endpoint = {
    openai: { method: 'POST', path: '/v1/chat/completions' },
  }
  data.data[0].supported_endpoint_types = ['openai']
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  expect(
    await screen.findByRole('link', { name: 'Playground' })
  ).toHaveAttribute('href', '/playground?model=example')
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

it.each([
  ['<=', '≤', '>'],
  ['<', '<', '≥'],
])(
  'shows both sides of the exact %s context threshold in the customer table',
  async (op, left, right) => {
    const data = response()
    data.data[0] = {
      ...data.data[0],
      billing_mode: 'tiered_expr',
      billing_expr: `len ${op} 524288 ? tier("standard", p * 1 + c * 4 + cr * 0.5) : tier("long", p * 2 + c * 8 + cr * 1)`,
    }
    vi.mocked(getPricing).mockResolvedValue(data)
    show(PublicModelDetails)
    const quote = within(
      await screen.findByRole('region', { name: 'Model pricing' })
    )
    expect(quote.getByText(`Full input length ${left} 524,288`)).toBeVisible()
    expect(quote.getByText(`Full input length ${right} 524,288`)).toBeVisible()
    expect(quote.queryByText('standard')).not.toBeInTheDocument()
    expect(quote.queryByText('long')).not.toBeInTheDocument()
    expect(quote.getByText('¥64')).toBeVisible()
    await userEvent.setup().click(quote.getByRole('button', { name: '1K' }))
    expect(quote.getByText(`Full input length ${left} 524,288`)).toBeVisible()
    expect(quote.getByText('¥0.064')).toBeVisible()
  }
)

it('omits internal tier labels for an unconditional token rate', async () => {
  const data = response()
  data.data[0] = {
    ...data.data[0],
    billing_mode: 'tiered_expr',
    billing_expr: 'tier("base", p * 1 + c * 4 + cr * 0.5 + cc * 1 + cc1h * 2)',
  }
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  const quote = within(
    await screen.findByRole('region', { name: 'Model pricing' })
  )
  expect(quote.getByText('¥32')).toBeVisible()
  expect(quote.queryByText('base')).not.toBeInTheDocument()
  expect(
    quote.queryByRole('columnheader', { name: 'Tier' })
  ).not.toBeInTheDocument()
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
  expect(screen.getByRole('region', { name: 'Price list' })).toContainElement(
    screen.getByRole('heading', { name: 'Price list', level: 2 })
  )
  expect(table.getByRole('link', { name: 'vendor/video-01' })).toHaveAttribute(
    'href',
    '/pricing/vendor%2Fvideo-01'
  )
  expect(table.getByText(/¥0\.5/)).toBeVisible()
})

it.each([
  ['happywan-prime', '/guide/models/happywan-prime'],
  ['doubao-seedance-2-5-260628', '/guide/models/doubao-seedance-2-5-260628'],
  ['qwen-image-3.0', '/guide/models/qwen-image-3.0'],
  ['vendor/test', '/guide/models/vendor%2Ftest'],
])('links %s directly to its request documentation', async (id, href) => {
  const data = response()
  params.modelId = id
  data.data[0].model_name = id
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  expect(
    await screen.findByRole('link', { name: 'API reference' })
  ).toHaveAttribute('href', href)
})

it.each([
  ['doubao-seedance-2-5-flash-261115-betydance', ['480P', '720P'], '4–30 s'],
  ['doubao-seedance-2-0-mini-260616-betydance', ['480P', '720P'], '4–15 s'],
  ['doubao-seedance-2-0-260128', ['480P', '720P', '1080P', '4K'], '4–15 s'],
  ['MiniMax-H3', ['768P'], '5–15 s'],
  ['happywan-prime', ['480P', '720P', '1080P', '4K'], '2–45 s'],
  ['qwen-image-3.0', ['1K', '2K', '4K'], '1–4'],
] as const)(
  'shows exact output options on %s without other tiers',
  async (id, levels, duration) => {
    const data = response()
    params.modelId = id
    data.data[0].model_name = id
    vi.mocked(getPricing).mockResolvedValue(data)
    show(PublicModelDetails)
    const specs = within(
      await screen.findByRole('region', { name: 'Output specifications' })
    )
    expect(specs.getByText(duration)).toBeVisible()
    for (const level of ['480P', '720P', '768P', '1080P', '1K', '2K', '4K']) {
      const btn = specs.queryByRole('button', { name: level })
      if ((levels as readonly string[]).includes(level)) {
        expect(btn).toBeVisible()
      } else {
        expect(btn).not.toBeInTheDocument()
      }
    }
    await userEvent.click(specs.getByRole('button', { name: levels[0] }))
    expect(specs.getByRole('button', { name: levels[0] })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  }
)

it('keeps supported levels visible next to the model in pricing', async () => {
  const data = response()
  data.data[0].model_name = 'doubao-seedance-2-5-flash-261115'
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByText('480P')).toBeVisible()
  expect(table.getByText('720P')).toBeVisible()
  expect(table.queryByText('4K')).not.toBeInTheDocument()
})

it.each([
  ['4K', '4K'],
  ['17K', '720P'],
])(
  'keeps only an advertised resolution from a model guide (%s)',
  async (input, expected) => {
    const data = response()
    params.modelId = 'happywan-prime'
    params.resolution = input
    data.data[0].model_name = params.modelId
    vi.mocked(getPricing).mockResolvedValue(data)
    show(PublicModelDetails)
    expect(
      await screen.findByRole('button', { name: expected })
    ).toHaveAttribute('aria-pressed', 'true')
    const link = screen
      .getByRole('link', { name: 'API reference' })
      .getAttribute('href')
    expect(link).toBe(
      input === '4K'
        ? '/guide/models/happywan-prime?resolution=4K'
        : '/guide/models/happywan-prime'
    )
  }
)

function videoPricing() {
  const data = response('premium')
  data.data[0] = {
    ...data.data[0],
    billing_mode: 'tiered_expr',
    billing_expr:
      'u("quality") == "4K" ? tier("4K", u("tokens") * 10 / 1000000) : tier("HD", u("tokens") * 5 / 1000000)',
    billing_usage_schema: {
      quality: { enum: ['HD', '4K'] },
      tokens: { type: 'number', unit: 'token', description: { en: 'Video' } },
    },
    billing_usage_examples: [
      { label: 'HD clip', facts: { quality: 'HD', tokens: 100000 } },
    ],
  }
  return data
}

it('marks the selected resolution without hiding any other prices or overriding the account group', async () => {
  const data = videoPricing()
  params.modelId = 'happywan-prime'
  data.data[0] = {
    ...data.data[0],
    model_name: params.modelId,
    billing_expr:
      'u("resolution") == "4K" ? tier("4K", u("tokens") * 10 / 1000000) : tier("720P", u("tokens") * 5 / 1000000)',
    billing_usage_schema: {
      resolution: { enum: ['720P', '4K'] },
      tokens: { type: 'number', unit: 'token' },
    },
    billing_usage_examples: [],
  }
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  const quote = within(
    await screen.findByRole('region', { name: 'Model pricing' })
  )
  const row = quote.getByText('¥40').closest('tr')
  await userEvent.click(screen.getByRole('button', { name: '4K' }))
  expect(row).toHaveClass('cx-current-rate')
  expect(screen.getByText('4K · 16:9 · 5 s')).toBeVisible()
  expect(quote.getByText('¥20')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: '720P' }))
  expect(screen.getByText('720P · 16:9 · 5 s')).toBeVisible()
  expect(row).not.toHaveClass('cx-current-rate')
  expect(quote.getByText('¥20').closest('tr')).toHaveClass('cx-current-rate')
})
it('scales video token prices for the selected group without scaling the example total', async () => {
  const user = userEvent.setup()
  vi.mocked(getPricing).mockResolvedValue(videoPricing())
  show(PublicModelDetails)
  const quote = within(
    await screen.findByRole('region', { name: 'Model pricing' })
  )
  expect(quote.getByText('¥40')).toBeVisible()
  expect(quote.getByText('¥20')).toBeVisible()
  expect(quote.getByText('≈ ¥2')).toBeVisible()
  await user.click(quote.getByRole('button', { name: '1K' }))
  expect(quote.getByRole('columnheader', { name: /1K token/i })).toBeVisible()
  expect(quote.getByText('¥0.04')).toBeVisible()
  expect(quote.getByText('¥0.02')).toBeVisible()
  expect(quote.getByText('≈ ¥2')).toBeVisible()
  expect(quote.queryByText('0.5x')).not.toBeInTheDocument()
  await user.click(quote.getByRole('button', { name: 'Recharge equivalent' }))
  expect(quote.getByText('¥0.01')).toBeVisible()
  expect(quote.getByText('≈ ¥1')).toBeVisible()
})

it('scales the full task price range and unit together in the price list', async () => {
  const user = userEvent.setup()
  vi.mocked(getPricing).mockResolvedValue(videoPricing())
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByText('¥20 – ¥40')).toBeVisible()
  await user.click(screen.getByRole('button', { name: '1K' }))
  expect(table.getByText('¥0.02 – ¥0.04')).toBeVisible()
  expect(table.getByText(/1K token/i)).toBeVisible()
})

it.each(['second', 'count'] as const)(
  'omits token controls for %s prices',
  async (unit) => {
    const data = response()
    data.data[0] = {
      ...data.data[0],
      billing_mode: 'tiered_expr',
      billing_expr: 'tier("base", u("quantity") * 0.125)',
      billing_usage_schema: { quantity: { type: 'number', unit } },
    }
    vi.mocked(getPricing).mockResolvedValue(data)
    show(PublicModelDetails)
    const quote = within(
      await screen.findByRole('region', { name: 'Model pricing' })
    )
    expect(quote.getByText('¥1')).toBeVisible()
    expect(
      quote.queryByRole('group', { name: 'Token unit' })
    ).not.toBeInTheDocument()
    expect(
      quote.getByRole('button', { name: 'Recharge equivalent' })
    ).toBeVisible()
  }
)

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

it('uses the selected channel quote exactly once and restores automatic pricing', async () => {
  const user = userEvent.setup()
  const data = response('premium')
  const price = { ...data.data[0], model_ratio: 1.25, completion_ratio: 2 }
  data.data[0].channels = [
    { channel_id: 21, source: 'model', ratio: 0.6, label: 'Route A', price },
    { channel_id: 22, source: 'channel', ratio: 0.8, label: 'Route B', price },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  const select = await screen.findByRole('combobox', {
    name: 'Upstream channel',
  })
  const region = within(screen.getByRole('region', { name: 'Model pricing' }))
  expect(region.getByText('¥4')).toBeVisible()
  for (const [label, expected] of [
    ['Route A #21', '¥12'],
    ['Route B #22', '¥16'],
    ['Automatic routing', '¥4'],
  ]) {
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: label }))
    expect(region.getByText(expected)).toBeVisible()
    if (label.includes('#')) {
      expect(
        screen.getByText(`X-CXY-Channel-ID: ${label.split('#')[1]}`)
      ).toBeVisible()
    }
  }
  expect(screen.queryByText(/X-CXY-Channel-ID/)).not.toBeInTheDocument()
})

it('shows the single configured channel price for the account, without a second discount', async () => {
  const data = response('premium')
  const price = { ...data.data[0] }
  data.data[0].channels = [
    { channel_id: 1, configured: true, source: 'model', ratio: 0.42, price },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(table.getByText('¥3.36')).toBeVisible()
  expect(table.getByText('¥6.72')).toBeVisible()
  expect(screen.getByText('¥5.04')).toBeVisible()
  expect(table.queryByText(/Compare channels/)).not.toBeInTheDocument()
  expect(table.getByRole('link', { name: 'Choose a channel' })).toHaveAttribute(
    'href',
    '/pricing/example#channel-prices'
  )
})
it('does not present one price as guaranteed for multiple channel tariffs', async () => {
  const data = response('premium')
  const price = { ...data.data[0] }
  data.data[0].channels = [
    { channel_id: 1, configured: true, source: 'model', ratio: 0.42, price },
    { channel_id: 2, configured: true, source: 'model', ratio: 1.08, price },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  expect(
    await screen.findByText('Select a channel to see your price.')
  ).toBeVisible()
  expect(screen.queryByText('Estimated cost')).not.toBeInTheDocument()
  const user = userEvent.setup()
  await user.click(screen.getByRole('combobox', { name: 'Upstream channel' }))
  await user.click(await screen.findByRole('option', { name: 'Channel #2' }))
  expect(screen.getByText('¥12.96')).toBeVisible()
  const quotes = within(
    screen.getByRole('list', { name: 'Compare channels' })
  ).getAllByRole('listitem')
  expect(quotes[0]).not.toHaveAttribute('aria-current')
  expect(quotes[1]).toHaveAttribute('aria-current', 'true')
  expect(quotes[1]).toHaveTextContent('¥8.64')
})

it('shows code examples immediately while keeping channel header bound to explicit channel selection', async () => {
  const user = userEvent.setup()
  const data = response('premium')
  data.supported_endpoint = {
    'ark-video-generation': {
      method: 'POST',
      path: '/api/v3/contents/generations/tasks',
    },
  }
  data.data[0].supported_endpoint_types = ['ark-video-generation']
  const price = { ...data.data[0] }
  data.data[0].channels = [
    { channel_id: 9, configured: true, source: 'legacy', ratio: 0.54, price },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  const select = await screen.findByRole('combobox', {
    name: 'Upstream channel',
  })
  expect(screen.getByText('Code examples')).toBeVisible()
  expect(screen.queryByText(/X-CXY-Channel-ID/)).not.toBeInTheDocument()
  await user.click(select)
  const only = await screen.findByRole('option', { name: 'Channel #9' })
  expect(
    screen.queryByRole('option', { name: 'Automatic routing' })
  ).not.toBeInTheDocument()
  await user.click(only)
  expect(screen.getByText('X-CXY-Channel-ID: 9')).toBeVisible()
})

it('shows the group price directly with no comparison for a single automatic route', async () => {
  const data = response('premium')
  data.data[0].channels = [
    {
      channel_id: 7,
      source: 'legacy',
      ratio: 0.5,
      label: 'Only route',
      price: { ...data.data[0] },
    },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(
    table.getAllByRole('columnheader').map((node) => node.textContent)
  ).toEqual(['Model', 'Billing type', 'Price', 'Actions'])
  expect(
    table.queryByText(/Compare channels|Choose a channel|Only route/)
  ).not.toBeInTheDocument()
  expect(table.getByText('¥4')).toBeVisible()
  expect(table.getByText('¥8')).toBeVisible()
  expect(table.queryByText('—')).not.toBeInTheDocument()
})

it('keeps optional routing accessible without leading with a comparison', async () => {
  const data = response()
  data.data[0].channels = [
    { channel_id: 7, source: 'legacy', ratio: 1, price: { ...data.data[0] } },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)
  const summary = await screen.findByText(
    'Upstream channel · Automatic routing'
  )
  expect(summary.closest('details')).not.toHaveAttribute('open')
  expect(screen.queryByText(/Compare channels/)).not.toBeInTheDocument()
  await userEvent.click(summary)
  expect(
    screen.getByRole('combobox', { name: 'Upstream channel' })
  ).toBeVisible()
})

it('lists named channel quotes with the effective discount exactly once, including a free offer', async () => {
  const data = response('premium')
  const price = { ...data.data[0] }
  data.data[0].channels = [
    {
      channel_id: 2,
      configured: true,
      label: 'East',
      source: 'channel',
      ratio: 0.42,
      price,
    },
    {
      channel_id: 3,
      configured: true,
      label: 'West',
      source: 'model',
      ratio: 1.08,
      price,
    },
    {
      channel_id: 4,
      configured: true,
      label: 'North',
      source: 'model',
      ratio: 0,
      price,
    },
  ]
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  const quotes = within(
    table.getByRole('list', { name: 'Compare channels' })
  ).getAllByRole('listitem')
  expect(quotes).toHaveLength(3)
  expect(quotes[0]).toHaveTextContent(/East.*¥3.36.*¥6.72/)
  expect(quotes[1]).toHaveTextContent(/West.*¥8.64.*¥17.28/)
  expect(quotes[2]).toHaveTextContent(/North.*¥0.*¥0/)
  expect(table.getByRole('link', { name: 'Choose a channel' })).toHaveAttribute(
    'href',
    '/pricing/example#channel-prices'
  )
  expect(
    screen.queryByText('No price available for this group.')
  ).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '1K' }))
  expect(quotes[0]).toHaveTextContent('¥0.00336')
  const calculator = within(
    screen.getByRole('region', { name: 'Cost calculator' })
  )
  expect(
    calculator.getByRole('link', { name: 'Choose a channel' })
  ).toHaveAttribute('href', '/pricing/example?tokenUnit=K#channel-prices')
})

it('filters by the model library categories, preserves category in details and resets the list', async () => {
  const user = userEvent.setup()
  const data = response()
  data.data.push({
    ...data.data[0],
    id: 2,
    model_name: 'happywan',
    quota_type: 1,
    model_price: 0.25,
    supported_endpoint_types: ['openai-video'],
  })
  vi.mocked(getPricing).mockResolvedValue(data)
  show(Pricing)
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  const categories = within(
    screen.getByRole('group', { name: 'Model category' })
  )
  expect(
    categories.queryByRole('button', { name: 'Image generation' })
  ).not.toBeInTheDocument()
  await user.click(categories.getByRole('button', { name: 'Video generation' }))
  expect(table.getByRole('link', { name: 'happywan' })).toHaveAttribute(
    'href',
    '/pricing/happywan?category=video'
  )
  expect(table.queryByText('example')).not.toBeInTheDocument()
  expect(
    screen.queryByRole('group', { name: 'Token unit' })
  ).not.toBeInTheDocument()
  expect(table.getByText('¥2')).toBeVisible()
  expect(table.queryByText(/openai-video|—/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Card view' }))
  expect(table.getByRole('link', { name: 'happywan' })).toHaveAttribute(
    'href',
    '/pricing/happywan?category=video&view=card'
  )
  await user.click(screen.getByRole('button', { name: 'Reset filters' }))
  expect(table.getByRole('link', { name: 'example' })).toBeVisible()
  expect(screen.getByRole('group', { name: 'Token unit' })).toBeVisible()
})

it('dynamically filters MediaSpecs by passage capabilities, shows plain-RMB Seedance estimates, and links direct API key binding', async () => {
  const user = userEvent.setup()
  const data = response('default')
  data.supported_endpoint = {
    'ark-video-generation': {
      method: 'POST',
      path: '/api/v3/contents/generations/tasks',
    },
    'openai-video': {
      method: 'POST',
      path: '/v1/videos',
    },
  }
  params.modelId = 'doubao-seedance-2.5'
  const baseModel: PricingModel = {
    ...data.data[0],
    model_name: 'doubao-seedance-2.5',
    supported_endpoint_types: ['ark-video-generation', 'openai-video'],
    billing_mode: 'tiered_expr',
    billing_expr: 'tier("base", u("tokens") * 5 / 1000000)',
    billing_usage_schema: {
      tokens: { type: 'number', unit: 'token' },
      resolution: { enum: ['480P', '720P', '1080P', '4K'] },
      video_input: { type: 'boolean' },
    },
  }
  data.data[0] = {
    ...baseModel,
    channels: [
      {
        channel_id: 11,
        configured: true,
        source: 'model',
        ratio: 1,
        label: 'Official Full Passage',
        capability: {
          resolutions: ['1080P', '4K'],
          formats: ['MP4', 'MOV'],
          note: 'Supports 4K and MOV output',
        },
        price: baseModel,
      },
      {
        channel_id: 9,
        configured: true,
        source: 'model',
        ratio: 0.8,
        label: 'Standard Passage',
        capability: {
          resolutions: ['480P', '720P'],
          formats: ['MP4'],
          note: 'Fixed aspect ratio MP4 only',
        },
        price: baseModel,
      },
    ],
  }
  vi.mocked(getPricing).mockResolvedValue(data)
  show(PublicModelDetails)

  const select = await screen.findByRole('combobox', {
    name: 'Upstream channel',
  })
  expect(screen.getByText('Code examples')).toBeVisible()
  await user.click(select)
  await user.click(
    await screen.findByRole('option', { name: 'Standard Passage #9' })
  )

  const specs = within(
    screen.getByRole('region', { name: 'Output specifications' })
  )
  expect(specs.getByRole('button', { name: '480P' })).toBeVisible()
  expect(specs.getByRole('button', { name: '720P' })).toBeVisible()
  expect(
    specs.queryByRole('button', { name: '1080P' })
  ).not.toBeInTheDocument()
  expect(specs.queryByRole('button', { name: '4K' })).not.toBeInTheDocument()
  expect(specs.getByText('Fixed aspect ratio MP4 only')).toBeVisible()

  expect(
    screen.getByRole('link', { name: 'Bind passage & create API key' })
  ).toHaveAttribute('href', '/keys?create=1&channel_id=9')

  const pricingRegion = within(
    screen.getByRole('region', { name: 'Model pricing' })
  )
  expect(pricingRegion.getByText(/108,000 tokens/)).toBeVisible()
  expect(pricingRegion.getByText(/Billing safety:/)).toBeVisible()
})

it('defaults signed-in users with an empty group to the default user group and lets unconfigured dedicated groups inherit default discount and billing method', async () => {
  act(() =>
    useAuthStore
      .getState()
      .auth.setUser({ id: 18, username: 'newcomer', role: 1, group: '' })
  )
  const defaultPayload = response('default')
  defaultPayload.group_ratio = { default: 0.8 }
  defaultPayload.pricing_group = undefined
  vi.mocked(getPricing).mockResolvedValueOnce(defaultPayload)
  useSystemConfigStore
    .getState()
    .setConfig({ currency: { ...yuanCurrency(), usdExchangeRate: 8 } })
  const firstView = render(
    <QueryClientProvider client={client}>
      <Pricing />
    </QueryClientProvider>
  )
  const table = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  expect(screen.getAllByText('Default user group').length).toBeGreaterThan(0)
  // Official input = 0.5 * 2 * 8 = ¥8; default group 80% discount = ¥6.4
  expect(table.getByText('¥6.4')).toBeVisible()
  firstView.unmount()

  client.clear()
  act(() =>
    useAuthStore.getState().auth.setUser({
      id: 19,
      username: 'corp-member',
      role: 1,
      group: 'enterprise_custom',
    })
  )
  const dedicatedFallbackPayload: PricingData = {
    ...response('enterprise_custom'),
    group_ratio: { default: 0.75 },
    data: [
      {
        id: 9,
        model_name: 'wan3.0-video',
        quota_type: 0,
        model_ratio: 0,
        completion_ratio: 0,
        billing_mode: 'tiered_expr',
        billing_expr: 'tier("base", u("seconds") * 0.25)',
        billing_usage_schema: {
          seconds: {
            type: 'number',
            unit: 'second',
            description: { en: 'Video generation unit price' },
          },
        },
        enable_groups: ['default', 'enterprise_custom'],
      },
    ],
  }
  vi.mocked(getPricing).mockResolvedValueOnce(dedicatedFallbackPayload)
  show(Pricing)
  const secondTable = within(
    await screen.findByRole('table', { name: 'Model pricing' })
  )
  // Official = 0.25 * 8 = ¥2/s; inheriting default 75% discount = ¥1.5/s with task-billing method
  expect(secondTable.getByText('Task billing')).toBeVisible()
  expect(secondTable.getByText(/¥1\.5/)).toBeVisible()
})
