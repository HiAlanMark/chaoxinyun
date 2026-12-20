import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi } from 'vitest'

import { catalog } from '../catalog'
import { Market } from '../market'

const state = vi.hoisted(() => ({
  filters: {} as { resolution?: string },
  navigate: vi.fn(),
}))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useSearch: () => state.filters,
  useNavigate: () => state.navigate,
}))

it('filters live entries by exact output level in the library, including the price view', async () => {
  const user = userEvent.setup()
  const entries = catalog(
    [
      'happywan-prime',
      'doubao-seedance-2-0-fast-260128',
      'qwen-image-2.0',
      'qwen3-0.6b-local',
    ].map((model_name, id) => ({
      id,
      model_name,
      enable_groups: ['default'],
      completion_ratio: 1,
      quota_type: 0,
      model_ratio: 1,
    }))
  )
  const page = (
    <Market
      pricingGroup='default'
      entries={entries}
      loading={false}
      error={false}
      retry={vi.fn()}
      blocked={false}
      enabled
    />
  )
  const view = render(page)
  const levels = within(
    screen.getByRole('group', { name: 'Filter by resolution' })
  )
  const getRows = () => screen.getAllByRole('article')
  expect(getRows()).toHaveLength(4)
  const fast = getRows().find((card) =>
    card.textContent?.includes('doubao-seedance-2-0-fast-260128')
  )
  if (!fast) throw new Error('Missing Fast model card')
  expect(within(fast).getByText('480P')).toBeVisible()
  expect(within(fast).queryByText('1080P')).toBeNull()
  await user.click(levels.getByRole('button', { name: '4K' }))
  expect(state.navigate).toHaveBeenCalledWith(
    expect.objectContaining({
      search: expect.objectContaining({ resolution: '4K' }),
    })
  )
  state.filters = { resolution: '4K' }
  view.rerender(<Market {...page.props} />)
  expect(getRows()).toHaveLength(2)
  for (const card of getRows()) {
    expect(
      within(card).getByRole('link', { name: 'API reference' })
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/guide\/models\/[^?]+\?resolution=4K$/)
    )
  }
  await user.click(screen.getByRole('button', { name: 'Pricing' }))
  for (const row of getRows()) expect(within(row).getByText('4K')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(state.navigate.mock.lastCall?.[0].search.resolution).toBeUndefined()
})
