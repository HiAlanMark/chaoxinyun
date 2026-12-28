import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

import { getChannelPricing, saveChannelPricing } from '../../api'
import { ChannelPricingCard } from '../channel-pricing-card'

vi.mock('../../api', () => ({
  getChannelPricing: vi.fn(),
  saveChannelPricing: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

it('renders side-by-side user group columns, previews overrides, and preserves other groups on save', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 8,
    revision: 'r1',
    rules: [
      {
        channel_id: 1,
        allowed_groups: ['default', 'vip'],
        group_ratios: { vip: 0.5 },
      },
    ],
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
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const sheet = await screen.findByRole('region', { name: '#1 Route A' })
  // Passage tables default to collapsed 1-line state; click top-right Expand button to open, Collapse to compress back, then Expand to edit
  expect(sheet).toHaveAttribute('data-collapsed', 'true')
  expect(within(sheet).queryByRole('table')).not.toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Expand' }))
  expect(sheet).toHaveAttribute('data-collapsed', 'false')
  expect(within(sheet).getByRole('table')).toBeVisible()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Collapse' }))
  expect(sheet).toHaveAttribute('data-collapsed', 'true')
  expect(within(sheet).queryByRole('table')).not.toBeInTheDocument()
  fireEvent.click(within(sheet).getByRole('button', { name: 'Expand' }))

  // Official passage base price ¥2, default final ¥2, and vip final ¥1 are all visible simultaneously!
  expect(within(sheet).getAllByText('¥2')).toHaveLength(2)
  expect(within(sheet).getByText('¥1')).toBeVisible()

  const change = (name: string, value: string) =>
    fireEvent.change(within(sheet).getByLabelText(name), {
      target: { value },
    })

  // Direct single-layer discount off Official Base Price (¥2):
  // default Channel rate = 80% directly sets default final price to ¥1.6,
  // while vip (50%) keeps vip final price at ¥1, and passage benchmark stays locked to official ¥2.
  change('default Channel rate (%)', '80')
  expect(within(sheet).getByText('¥2')).toBeVisible()
  expect(within(sheet).getByText('¥1.6')).toBeVisible()
  expect(within(sheet).getByText('¥1')).toBeVisible()

  change('sample default Model rate (%)', '70')
  expect(within(sheet).getByText('¥1.4')).toBeVisible()

  change('sample default Model rate (%)', '60')
  expect(within(sheet).getByText('¥1.2')).toBeVisible()

  change('sample default Model rate (%)', '0')
  expect(within(sheet).getByText('¥0')).toBeVisible()

  change('sample default Model rate (%)', '')
  expect(within(sheet).getByText('¥1.6')).toBeVisible()

  change('default Channel rate (%)', '1001')
  expect(within(sheet).getByText('Save changes')).toBeDisabled()

  change('default Channel rate (%)', '80')
  fireEvent.click(within(sheet).getByText('Save changes'))
  expect(saveChannelPricing).not.toHaveBeenCalled()

  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 1,
        group_ratios: { vip: 0.5, default: 0.8 },
      }),
      'r1'
    )
  )
  client.clear()
})

it('displays multiple upstream sources as separate spreadsheet tables and supports batch saving', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  let revCount = 1
  vi.mocked(getChannelPricing).mockImplementation(async () => ({
    exchange: 1,
    revision: `rev-${revCount}`,
    rules: [
      { channel_id: 3, allowed_groups: ['default', 'vip1'] },
      { channel_id: 5, allowed_groups: ['default', 'vip1'] },
    ],
    channels: [
      {
        id: 3,
        name: 'Upstream One',
        groups: { default: 1, vip1: 1 },
        status: 1,
        models: [
          {
            id: 10,
            model_name: 'model-a',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip1'],
          },
        ],
      },
      {
        id: 5,
        name: 'Upstream Two',
        groups: { default: 1, vip1: 1 },
        status: 1,
        models: [
          {
            id: 20,
            model_name: 'model-b',
            model_price: 20,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip1'],
          },
        ],
      },
    ],
  }))
  vi.mocked(saveChannelPricing).mockImplementation(async () => {
    revCount += 1
  })

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const tableOne = await screen.findByRole('region', {
    name: '#3 Upstream One',
  })
  const tableTwo = await screen.findByRole('region', {
    name: '#5 Upstream Two',
  })
  expect(tableOne).toHaveAttribute('data-collapsed', 'true')
  expect(tableTwo).toHaveAttribute('data-collapsed', 'true')
  fireEvent.click(within(tableOne).getByRole('button', { name: 'Expand' }))
  fireEvent.click(within(tableTwo).getByRole('button', { name: 'Expand' }))

  fireEvent.change(
    within(tableOne).getByLabelText('model-a vip1 Model rate (%)'),
    { target: { value: '55' } }
  )
  expect(within(tableOne).getByText('¥5.5')).toBeVisible()

  fireEvent.change(
    within(tableTwo).getByLabelText('model-b default Model rate (%)'),
    { target: { value: '90' } }
  )
  expect(within(tableTwo).getByText('¥20')).toBeVisible()
  expect(within(tableTwo).getAllByText('¥18')).toHaveLength(2)

  fireEvent.click(screen.getByText('Save all tables (2)'))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() => expect(saveChannelPricing).toHaveBeenCalledTimes(2))
  expect(saveChannelPricing).toHaveBeenNthCalledWith(
    1,
    {
      channel_id: 3,
      allowed_groups: ['default', 'vip1'],
      group_model_ratios: { vip1: { 'model-a': 0.55 } },
    },
    'rev-1'
  )
  expect(saveChannelPricing).toHaveBeenNthCalledWith(
    2,
    {
      channel_id: 5,
      allowed_groups: ['default', 'vip1'],
      group_model_ratios: { default: { 'model-b': 0.9 } },
    },
    'rev-2'
  )
  client.clear()
})

it('configures passage visibility groups and per-model resolution capability pills in one table', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-cap',
    rules: [{ channel_id: 9, allowed_groups: ['default', 'vip'] }],
    channels: [
      {
        id: 9,
        name: 'Internal Supplier Remark',
        groups: { default: 1, vip: 0.8 },
        model_mapping: { 'doubao-seedance-2.5': 'doubao-seedance-2-5-260628' },
        status: 1,
        models: [
          {
            id: 30,
            model_name: 'doubao-seedance-2.5',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip'],
          },
        ],
      },
    ],
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const sheet = await screen.findByRole('region', {
    name: '#9 Internal Supplier Remark',
  })
  fireEvent.click(within(sheet).getByRole('button', { name: 'Expand' }))
  expect(
    within(sheet).getByText('Upstream: doubao-seedance-2-5-260628')
  ).toBeVisible()

  fireEvent.change(within(sheet).getByLabelText('Public passage name'), {
    target: { value: 'Standard Video Passage' },
  })
  // Delete "default" column from passage #9 -> default disappears from columns, leaving only vip + 2 empty slots!
  fireEvent.click(
    within(sheet).getByLabelText('#9 default Remove group from passage')
  )
  expect(
    within(sheet).queryByLabelText('default Channel rate (%)')
  ).not.toBeInTheDocument()
  // Candidate resolutions default to 480P/720P/1080P/4K all enabled; uncheck 1080P and 4K
  fireEvent.click(within(sheet).getByRole('button', { name: '1080P' }))
  fireEvent.click(within(sheet).getByRole('button', { name: '4K' }))
  fireEvent.change(
    within(sheet).getByLabelText('doubao-seedance-2.5 Passage capability note'),
    { target: { value: '480P/720P MP4 only' } }
  )

  fireEvent.click(within(sheet).getByText('Save changes'))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 9,
        label: 'Standard Video Passage',
        allowed_groups: ['vip'],
        capabilities: {
          'doubao-seedance-2.5': {
            resolutions: ['480P', '720P'],
            note: '480P/720P MP4 only',
          },
        },
      }),
      'rev-cap'
    )
  )
  client.clear()
})

it('caps matrix columns when there are many user groups and supports single-customer-group dedicated configuration across passages', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const manyGroups: Record<string, number> = {
    default: 1,
    vip1: 0.85,
    vip2: 0.8,
    studio_a: 1,
    studio_b: 1,
    studio_c: 1,
    studio_d: 1,
    studio_e: 1,
    studio_f: 1,
    studio_g: 1,
    studio_h: 1,
    studio_i: 1,
    studio_z: 0.9,
  }
  let rev = 1
  vi.mocked(getChannelPricing).mockImplementation(async () => ({
    exchange: 1,
    revision: `rev-many-${rev}`,
    rules: [
      {
        channel_id: 9,
        allowed_groups: Object.keys(manyGroups).sort(),
      },
      {
        channel_id: 11,
        label: 'Official Full Passage',
        allowed_groups: ['vip1'],
      },
    ],
    channels: [
      {
        id: 9,
        name: 'Standard Passage',
        groups: manyGroups,
        status: 1,
        models: [
          {
            id: 101,
            model_name: 'doubao-seedance-2.5',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: Object.keys(manyGroups),
          },
        ],
      },
      {
        id: 11,
        name: 'VIP Passage',
        groups: manyGroups,
        status: 1,
        models: [
          {
            id: 102,
            model_name: 'doubao-seedance-2.5',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: Object.keys(manyGroups),
          },
        ],
      },
    ],
  }))
  vi.mocked(saveChannelPricing).mockImplementation(async () => {
    rev += 1
  })

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const sheet9 = await screen.findByRole('region', {
    name: '#9 Standard Passage',
  })
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  // 1. 13 added user groups paginate 3 per page (Page 1 / 5), total 3 + 3 = 6 columns (front 3 = 50.5%, right 3 = 49.5%), with 0 empty header slots on full Page 1
  const cols = [...sheet9.querySelectorAll('colgroup col')].map((el) =>
    el.getAttribute('class')
  )
  expect(cols).toEqual([
    'w-[17%]',
    'w-[19%]',
    'w-[14.5%]',
    'w-[16.5%]',
    'w-[16.5%]',
    'w-[16.5%]',
  ])
  expect(
    within(sheet9).getByText('13 user groups · Page 1 / 5')
  ).toBeVisible()
  expect(
    sheet9.querySelectorAll('th[data-empty-group-slot="true"]')
  ).toHaveLength(0)
  expect(
    within(sheet9).queryByLabelText('studio_i Channel rate (%)')
  ).not.toBeInTheDocument()

  // Front 4 channel columns span 2 rows (rowSpan=2) to visually separate from the 2-row user-group cells
  const modelNameCell = within(sheet9)
    .getByText('doubao-seedance-2.5')
    .closest('td')
  expect(modelNameCell).toHaveAttribute('rowspan', '2')

  // 2. Flip to Page 3 / 5 and edit an unconfigured custom group discount digit-by-digit ("8" -> "80" -> ""):
  //    column order MUST NEVER jump or shift to another page while typing!
  fireEvent.click(within(sheet9).getByLabelText('#9 Group page 3'))
  const readVisibleGroupHeaders = () =>
    [...sheet9.querySelectorAll('thead tr:nth-child(2) th')]
      .slice(3)
      .map((th) => th.textContent?.trim() ?? '')
  const headersBeforeEdit = readVisibleGroupHeaders()
  expect(headersBeforeEdit).toHaveLength(3)
  const studioFInput = within(sheet9).getByLabelText(
    'studio_f Channel rate (%)'
  )
  studioFInput.focus()
  fireEvent.change(studioFInput, { target: { value: '8' } })
  expect(readVisibleGroupHeaders()).toEqual(headersBeforeEdit)
  expect(document.activeElement).toBe(studioFInput)
  fireEvent.change(studioFInput, { target: { value: '80' } })
  expect(readVisibleGroupHeaders()).toEqual(headersBeforeEdit)
  expect(document.activeElement).toBe(studioFInput)
  fireEvent.change(studioFInput, { target: { value: '' } })
  expect(readVisibleGroupHeaders()).toEqual(headersBeforeEdit)

  // 3. Flip to Page 5 / 5: shows the last 1 user group + 2 empty placeholder columns (total 3 slots)
  fireEvent.click(within(sheet9).getByLabelText('#9 Group page 5'))
  expect(
    within(sheet9).getByText('13 user groups · Page 5 / 5')
  ).toBeVisible()
  expect(
    within(sheet9).getByLabelText('vip2 Channel rate (%)')
  ).toBeVisible()
  expect(
    sheet9.querySelectorAll('th[data-empty-group-slot="true"]')
  ).toHaveLength(2)

  // 3. Real-time auto-search engine matches substrings immediately on every keystroke and pads remaining 2 slots with empty placeholders
  const searchInput = screen.getByLabelText('Auto-search user groups')
  fireEvent.change(searchInput, { target: { value: 'studio_h' } })
  expect(
    within(sheet9).getByText('1 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(
    within(sheet9).getByLabelText('studio_h Channel rate (%)')
  ).toBeVisible()
  expect(
    sheet9.querySelectorAll('th[data-empty-group-slot="true"]')
  ).toHaveLength(2)

  // Clear search restores all 13 groups across 5 pages
  fireEvent.click(screen.getAllByLabelText('Clear group search')[0])
  expect(
    within(sheet9).getByText('13 user groups · Page 1 / 5')
  ).toBeVisible()

  // 4. Passage #11 only has ['vip1'] allowed: unchecked groups are NOT displayed in columns (1 user group + 2 empty slots)!
  const sheet11 = await screen.findByRole('region', {
    name: '#11 VIP Passage',
  })
  expect(
    within(sheet11).getByText('1 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(
    within(sheet11).queryByLabelText('default Channel rate (%)')
  ).not.toBeInTheDocument()
  expect(
    sheet11.querySelectorAll('th[data-empty-group-slot="true"]')
  ).toHaveLength(2)

  // Click "+ Add user group" button right after pagination on #11 to add "vip2" -> column appears immediately!
  fireEvent.click(within(sheet11).getByLabelText('#11 Add user group'))
  const addSearch = await screen.findByLabelText('#11 Search user groups...')
  fireEvent.change(addSearch, { target: { value: 'vip2' } })
  fireEvent.click(await screen.findByRole('button', { name: /vip2/i }))
  expect(
    within(sheet11).getByText('2 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(
    within(sheet11).getByLabelText('vip2 Channel rate (%)')
  ).toBeVisible()

  // Per-model delete button removes model for vip2 (showing Removed + Restore), and Restore brings it back!
  fireEvent.click(
    within(sheet11).getByLabelText(
      'doubao-seedance-2.5 vip2 Remove model for this group'
    )
  )
  expect(within(sheet11).getByText('Removed')).toBeVisible()
  fireEvent.click(
    within(sheet11).getByLabelText(
      'doubao-seedance-2.5 vip2 Restore model for this group'
    )
  )
  expect(
    within(sheet11).getByLabelText('doubao-seedance-2.5 vip2 Model rate (%)')
  ).toBeVisible()
  // Delete vip2 back from #11 via column delete button so single-group view test below starts clean
  fireEvent.click(
    within(sheet11).getByLabelText('#11 vip2 Remove group from passage')
  )
  expect(
    within(sheet11).getByText('1 user groups · Page 1 / 1')
  ).toBeVisible()

  // Switch to Single Customer Group Dedicated View
  fireEvent.click(
    screen.getByRole('button', { name: 'By single customer group' })
  )
  const singleView = await screen.findByRole('region', {
    name: 'Single customer group pricing view',
  })

  // Search and pick studio_z in ComboboxInput
  const groupPicker = within(singleView).getByLabelText(
    'Select customer group to configure'
  )
  fireEvent.focus(groupPicker)
  fireEvent.change(groupPicker, { target: { value: 'studio_z' } })
  fireEvent.mouseDown(await screen.findByText('studio_z'))

  // Grant studio_z access to exclusive passage #11 via Switch, close #9 model for studio_z, and set single-model discount on #11
  fireEvent.click(
    within(singleView).getByLabelText(
      '#11 studio_z Allow access to this passage'
    )
  )
  fireEvent.click(
    within(singleView).getByLabelText(
      '#9 doubao-seedance-2.5 studio_z Allow model for this group'
    )
  )
  expect(
    within(singleView).getByText(
      'Not open to this customer group on this passage'
    )
  ).toBeVisible()
  fireEvent.change(
    within(singleView).getByLabelText('#9 studio_z Channel rate (%)'),
    { target: { value: '75' } }
  )
  fireEvent.change(
    within(singleView).getByLabelText(
      '#11 doubao-seedance-2.5 studio_z Model rate (%)'
    ),
    { target: { value: '60' } }
  )

  expect(within(singleView).getByText('¥6')).toBeVisible()

  fireEvent.click(screen.getByText('Save all tables (2)'))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 9,
        group_disabled_models: { studio_z: ['doubao-seedance-2.5'] },
        group_ratios: { studio_z: 0.75 },
      }),
      expect.stringMatching(/^rev-many-/)
    )
  )
  expect(saveChannelPricing).toHaveBeenCalledWith(
    expect.objectContaining({
      channel_id: 11,
      allowed_groups: ['studio_z', 'vip1'],
      group_model_ratios: { studio_z: { 'doubao-seedance-2.5': 0.6 } },
    }),
    expect.stringMatching(/^rev-many-/)
  )
  client.clear()
})

it('aggregates multiple upstream channels into one passage workbook with unified pricing, spec bounds, and one-click restore to open access', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-agg-1',
    rules: [
      {
        channel_id: 10,
        channel_ids: [10, 12],
        label: '精品通道',
        default_scale: 0.9,
        allowed_groups: ['vip'],
        group_ratios: { vip: 0.75 },
      },
    ],
    channels: [
      {
        id: 10,
        name: 'Supplier A',
        groups: { default: 1, vip: 0.8 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'wan3.0-video',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip'],
          },
        ],
      },
      {
        id: 12,
        name: 'Supplier B',
        groups: { default: 1, vip: 0.8 },
        status: 1,
        models: [
          {
            id: 2,
            model_name: 'doubao-seedance-2.5',
            model_price: 20,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip'],
          },
        ],
      },
    ],
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  // Secondary upstream #12 is absorbed into Passage #10 ("精品通道") instead of rendering a separate duplicate sheet
  const passageSheet = await screen.findByRole('region', {
    name: '#10 Supplier A',
  })
  fireEvent.click(within(passageSheet).getByRole('button', { name: 'Expand' }))
  expect(
    screen.queryByRole('region', { name: '#12 Supplier B' })
  ).not.toBeInTheDocument()
  expect(within(passageSheet).getByText('2 upstream channels')).toBeVisible()
  expect(within(passageSheet).getByText('wan3.0-video')).toBeVisible()
  expect(within(passageSheet).getByText('doubao-seedance-2.5')).toBeVisible()

  // Direct discount verification: vip 75% on ¥10 = ¥7.5 (NOT 90% * 75% = ¥6.75!)
  expect(within(passageSheet).getByText('¥7.5')).toBeVisible()
  expect(within(passageSheet).getByText('¥15')).toBeVisible()

  // One-click "Open to all user groups" restores default column alongside vip
  fireEvent.click(
    within(passageSheet).getByRole('button', {
      name: 'Open to all user groups',
    })
  )
  expect(
    within(passageSheet).getByLabelText('default Channel rate (%)')
  ).toBeVisible()

  // Configure extra capability bounds (duration & aspect ratios) on wan3.0-video (second sorted model row)
  fireEvent.click(
    within(passageSheet).getAllByRole('button', {
      name: 'Formats / ratios / duration...',
    })[1]
  )
  fireEvent.change(
    within(passageSheet).getByLabelText(
      'wan3.0-video Supported duration range'
    ),
    { target: { value: '5-15s' } }
  )
  fireEvent.change(
    within(passageSheet).getByLabelText('wan3.0-video Supported aspect ratios'),
    { target: { value: '16:9, 9:16' } }
  )

  fireEvent.click(within(passageSheet).getByText('Save changes'))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 10,
        channel_ids: [10, 12],
        label: '精品通道',
        default_scale: 0.9,
        allowed_groups: ['default', 'vip'],
        group_ratios: { vip: 0.75 },
        capabilities: {
          'wan3.0-video': {
            duration: '5-15s',
            ratios: ['16:9', '9:16'],
          },
        },
      }),
      'rev-agg-1'
    )
  )
  client.clear()
})

it('supports fast inline editing, upstream bundling, and matrix collapsing from the Passage quick overview table', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-overview-1',
    rules: [],
    channels: [
      {
        id: 21,
        name: 'Bailian Main',
        groups: { default: 1, vip: 0.8 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'qwen-max',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip'],
          },
        ],
      },
      {
        id: 22,
        name: 'Bailian Backup',
        groups: { default: 1 },
        status: 1,
        models: [
          {
            id: 2,
            model_name: 'qwen-max',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default'],
          },
        ],
      },
    ],
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const overview = await screen.findByTestId('passage-quick-overview-table')
  expect(overview).toHaveAttribute('data-collapsed', 'true')
  fireEvent.click(within(overview).getByRole('button', { name: 'Expand' }))
  expect(overview).toHaveAttribute('data-collapsed', 'false')
  // Collapse detail matrices so operator sees only the 1-table overview
  fireEvent.click(
    within(overview).getByRole('button', {
      name: 'Collapse model detail matrices',
    })
  )
  expect(
    screen.queryByRole('region', { name: '#21 Bailian Main' })
  ).not.toBeInTheDocument()

  // Edit public passage name, bundle #22 into #21, and pick 85% default preset right in the row
  fireEvent.change(
    within(overview).getByLabelText('Passage #21 public name'),
    { target: { value: '阿里百炼精品通道' } }
  )
  fireEvent.change(
    within(overview).getByLabelText('Bundle upstream into passage #21'),
    { target: { value: '22' } }
  )
  const row21 = within(overview)
    .getByLabelText('Passage #21 public name')
    .closest('tr') as HTMLElement
  fireEvent.click(within(row21).getByRole('button', { name: '85%' }))

  fireEvent.click(within(row21).getByRole('button', { name: 'Save row' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenCalledWith(
      expect.objectContaining({
        channel_id: 21,
        channel_ids: [21, 22],
        label: '阿里百炼精品通道',
        group_ratios: { default: 0.85 },
      }),
      'rev-overview-1'
    )
  )
  client.clear()
})

it('renders structured per-resolution variable prices and surfaces upstream remark & duplicate passage name alerts', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-excel-1',
    rules: [
      {
        channel_id: 5,
        label: '标准视频通道',
        allowed_groups: ['default', 'vip'],
        group_model_ratios: { default: { 'wan3.0-video': 0.35 } },
      },
      {
        channel_id: 9,
        label: '标准视频通道',
      },
    ],
    channels: [
      {
        id: 5,
        name: 'GoodPut AI',
        priority: 10,
        weight: 1,
        groups: { default: 1, vip: 0.5 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'wan3.0-video',
            quota_type: 0,
            model_ratio: 0,
            completion_ratio: 0,
            billing_mode: 'tiered_expr',
            billing_expr:
              'u("resolution") == "480P" ? tier("480P", u("seconds") * 0.3 + u("input_seconds") * 0.3) : u("resolution") == "720P" ? tier("720P", u("seconds") * 0.6 + u("input_seconds") * 0.6) : tier("1080P", u("seconds") * 1.2 + u("input_seconds") * 1.2)',
            enable_groups: ['default', 'vip'],
          },
        ],
      },
      {
        id: 9,
        name: 'millu Seedance',
        priority: 20,
        remark:
          '验收未通过 · 4 个原始型号均返回未开通或无权使用，密钥的授权模型列表为空。',
        groups: { default: 1 },
        status: 1,
        models: [],
      },
    ],
  })

  render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const banner = await screen.findByTestId('upstream-inspection-banner')
  expect(within(banner).getByText(/#5 \/ #9 · 标准视频通道/)).toBeVisible()
  expect(within(banner).getByText(/验收未通过/)).toBeVisible()

  const sheet5 = await screen.findByRole('region', { name: '#5 GoodPut AI' })
  // Duplicate passage name warning badge on #5 is already visible in the 1-line collapsed summary, and expanding reveals prices
  expect(within(sheet5).getByText('Duplicate name with #9')).toBeVisible()
  fireEvent.click(within(sheet5).getByRole('button', { name: 'Expand' }))
  // Structured per-resolution base prices (¥0.3 / ¥0.6 / ¥1.2) and 35% discounted prices (¥0.105 / ¥0.21 / ¥0.42)
  expect(within(sheet5).getAllByText('¥0.3').length).toBeGreaterThanOrEqual(1)
  expect(within(sheet5).getByText('¥0.105')).toBeVisible()
  expect(within(sheet5).getByText('¥0.21')).toBeVisible()
  expect(within(sheet5).getByText('¥0.42')).toBeVisible()
  // VIP 50% inherited discount prices (¥0.15 / ¥0.3 / ¥0.6)
  expect(within(sheet5).getByText('¥0.15')).toBeVisible()
  client.clear()
})

it('defaults unconfigured passages to 0 open user groups, allows deleting the last user group, and immediately persists group additions/deletions to backend', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  let serverRev = 1
  let serverRules: Array<{
    channel_id: number
    allowed_groups?: string[]
    closed_all_groups?: boolean
  }> = []

  vi.mocked(getChannelPricing).mockImplementation(async () => ({
    exchange: 1,
    revision: `rev-zheyin-${serverRev}`,
    rules: serverRules,
    channels: [
      {
        id: 12,
        name: '浙引元朝',
        groups: { default: 1, vip1: 0.85 },
        status: 1,
        models: [
          {
            id: 201,
            model_name: 'happywan',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['default', 'vip1'],
          },
        ],
      },
    ],
  }))
  vi.mocked(saveChannelPricing).mockImplementation(async (rule) => {
    serverRev += 1
    serverRules = [rule]
  })

  const { unmount } = render(
    <QueryClientProvider client={client}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )

  const sheet12 = await screen.findByRole('region', { name: '#12 浙引元朝' })
  // Collapsed row already shows Closed to all user groups
  expect(
    within(sheet12).getByText('Closed to all user groups')
  ).toBeVisible()

  fireEvent.click(within(sheet12).getByRole('button', { name: 'Expand' }))

  // 1. Default closed to ALL user groups: 0 user groups open, empty hint shown, neither default nor vip1 columns exist
  expect(
    within(sheet12).getByText('0 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(within(sheet12).getByText('No user groups open yet')).toBeVisible()
  expect(
    within(sheet12).queryByLabelText('default Channel rate (%)')
  ).not.toBeInTheDocument()
  expect(
    within(sheet12).queryByLabelText('vip1 Channel rate (%)')
  ).not.toBeInTheDocument()

  // 2. Manually add vip1 -> auto-persists to backend immediately without clicking Save changes!
  fireEvent.click(within(sheet12).getByLabelText('#12 Add user group'))
  fireEvent.click(await screen.findByRole('button', { name: /vip1/i }))
  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenLastCalledWith(
      { channel_id: 12, allowed_groups: ['vip1'] },
      'rev-zheyin-1'
    )
  )
  expect(
    within(sheet12).getByText('1 user groups · Page 1 / 1')
  ).toBeVisible()

  // 3. Delete the LAST remaining user group (vip1): Delete button is enabled and immediately persists closed_all_groups: true!
  const deleteLastBtn = within(sheet12).getByLabelText(
    '#12 vip1 Remove group from passage'
  )
  expect(deleteLastBtn).toBeEnabled()
  fireEvent.click(deleteLastBtn)

  await waitFor(() =>
    expect(saveChannelPricing).toHaveBeenLastCalledWith(
      { channel_id: 12, closed_all_groups: true },
      'rev-zheyin-2'
    )
  )
  expect(
    within(sheet12).getByText('0 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(
    within(sheet12).queryByLabelText('vip1 Channel rate (%)')
  ).not.toBeInTheDocument()

  // 4. Simulate full browser refresh: unmount + fresh QueryClient render -> deleted user group stays gone!
  unmount()
  client.clear()

  const freshClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  render(
    <QueryClientProvider client={freshClient}>
      <ChannelPricingCard />
    </QueryClientProvider>
  )
  const refreshedSheet = await screen.findByRole('region', {
    name: '#12 浙引元朝',
  })
  fireEvent.click(
    within(refreshedSheet).getByRole('button', { name: 'Expand' })
  )
  expect(
    within(refreshedSheet).getByText('0 user groups · Page 1 / 1')
  ).toBeVisible()
  expect(
    within(refreshedSheet).queryByLabelText('vip1 Channel rate (%)')
  ).not.toBeInTheDocument()
  freshClient.clear()
})
