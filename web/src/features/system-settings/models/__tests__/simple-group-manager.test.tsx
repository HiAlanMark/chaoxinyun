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
  getSystemOptions,
  saveChannelPricing,
  updateSystemOption,
} from '../../api'
import {
  QuickCreateGroupDialog,
  SimpleGroupManagerCard,
} from '../simple-group-manager-card'
import { useAuthStore } from '@/stores/auth-store'

vi.mock('../../api', () => ({
  getChannelPricing: vi.fn(),
  getSystemOptions: vi.fn(),
  saveChannelPricing: vi.fn(),
  updateSystemOption: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
})

it('creates private customer groups, flags <20% discount typos, protects default/active groups, and saves safely', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'r1',
    rules: [
      {
        channel_id: 3,
        allowed_groups: ['whitelist_ref'],
        group_model_ratios: { VIP2: { 'wan3.0': 0.65 } },
      },
    ],
    channels: [],
  })
  vi.mocked(updateSystemOption).mockResolvedValue({
    success: true,
    message: '',
  })

  render(
    <QueryClientProvider client={client}>
      <SimpleGroupManagerCard
        groupRatioJson='{"default":1,"VIP2":1,"whitelist_ref":1,"leaked_group":0.85}'
        userUsableGroupsJson='{"default":"标准用户组","leaked_group":""}'
        restrictedGroupsJson='[]'
      />
    </QueryClientProvider>
  )

  expect(await screen.findByText('VIP2')).toBeVisible()

  // Quick-add a new customer group with 80% (8折)
  fireEvent.change(screen.getByLabelText('New customer group name'), {
    target: { value: 'JiaxingVIP' },
  })
  fireEvent.change(screen.getByLabelText('New group default rate (%)'), {
    target: { value: '80' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add group' }))

  expect(screen.getByText('JiaxingVIP')).toBeVisible()

  // Simulate clerk typo: typing 8 instead of 80 on JiaxingVIP
  fireEvent.change(
    screen.getByLabelText('JiaxingVIP Default group rate (%)'),
    { target: { value: '8' } }
  )
  expect(
    screen.getByText(/Enter 80 for 20% off/i)
  ).toBeVisible()

  // Fix typo back to 80
  fireEvent.change(
    screen.getByLabelText('JiaxingVIP Default group rate (%)'),
    { target: { value: '80' } }
  )

  // Convert accidentally public group back to customer-private
  fireEvent.click(screen.getByText('Set to customer-private'))

  // Enable Dedicated whitelist-only mode on JiaxingVIP, and verify whitelist_ref is protected from deletion
  fireEvent.click(
    screen.getByLabelText('JiaxingVIP Dedicated whitelist-only group')
  )
  const whitelistRow = screen.getByText('whitelist_ref').closest('tr')
  expect(whitelistRow).not.toBeNull()
  expect(
    within(whitelistRow as HTMLElement).getByRole('button', {
      name: /Clear custom channel discounts/i,
    })
  ).toBeDisabled()

  // Save and confirm
  fireEvent.click(screen.getByRole('button', { name: 'Save group settings' }))
  const dialog = within(await screen.findByRole('alertdialog'))
  fireEvent.click(dialog.getAllByRole('button').at(-1) as HTMLElement)

  await waitFor(() => expect(updateSystemOption).toHaveBeenCalledTimes(1))
  const callArg = vi.mocked(updateSystemOption).mock.calls[0][0] as {
    updates: Array<{ key: string; value: string }>
  }
  const savedRatios = JSON.parse(
    callArg.updates.find((u) => u.key === 'GroupRatio')?.value ?? '{}'
  )
  const savedUsable = JSON.parse(
    callArg.updates.find((u) => u.key === 'UserUsableGroups')?.value ?? '{}'
  )
  const savedRestricted = JSON.parse(
    callArg.updates.find((u) => u.key === 'RestrictedGroups')?.value ?? '[]'
  )

  expect(savedRatios.JiaxingVIP).toBe(0.8)
  // JiaxingVIP and leaked_group are NOT in public UserUsableGroups; only default remains public!
  expect(savedUsable).toEqual({ default: '标准用户组' })
  expect(savedRestricted).toEqual(['JiaxingVIP'])
  client.clear()
})

it('clones an existing group discount template across exclusive passages and model overrides when creating a new customer group', async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const prevUser = useAuthStore.getState().auth.user
  useAuthStore.setState((s) => ({
    ...s,
    auth: {
      ...s.auth,
      user: {
        id: 1,
        username: 'root',
        displayName: 'Root',
        role: 100,
      } as never,
    },
  }))

  vi.mocked(getSystemOptions).mockResolvedValue({
    success: true,
    message: '',
    data: [{ key: 'GroupRatio', value: '{"default":1,"VIP2":0.85}' }],
  })
  vi.mocked(updateSystemOption).mockResolvedValue({
    success: true,
    message: '',
  })
  vi.mocked(getChannelPricing).mockResolvedValue({
    exchange: 1,
    revision: 'rev-clone-1',
    rules: [
      {
        channel_id: 11,
        label: 'Official Full Passage',
        allowed_groups: ['VIP2'],
        model_allowed_groups: { 'doubao-seedance-2.5': ['VIP2'] },
        group_ratios: { VIP2: 0.75 },
        group_model_ratios: { VIP2: { 'doubao-seedance-2.5': 0.65 } },
      },
    ],
    channels: [
      {
        id: 11,
        name: 'Passage 11',
        groups: { default: 1, VIP2: 0.85 },
        status: 1,
        models: [
          {
            id: 1,
            model_name: 'doubao-seedance-2.5',
            model_price: 10,
            quota_type: 1,
            model_ratio: 0,
            completion_ratio: 0,
            enable_groups: ['VIP2'],
          },
        ],
      },
    ],
  })
  vi.mocked(saveChannelPricing).mockResolvedValue(undefined)

  const onCreated = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <QuickCreateGroupDialog
        open
        onOpenChange={() => undefined}
        onCreated={onCreated}
      />
    </QueryClientProvider>
  )

  fireEvent.change(await screen.findByLabelText('Group name'), {
    target: { value: 'VIP3' },
  })
  const cloneInput = screen.getByLabelText(
    'Clone discounts from existing group (optional)'
  )
  await waitFor(() => expect(getSystemOptions).toHaveBeenCalled())
  fireEvent.focus(cloneInput)
  fireEvent.mouseDown(await screen.findByText('VIP2'))

  // Default group rate prefills to 85% from VIP2
  expect(screen.getByLabelText('Default group rate (%)')).toHaveValue(85)

  fireEvent.click(screen.getByRole('button', { name: 'Create user group' }))

  await waitFor(() => expect(saveChannelPricing).toHaveBeenCalledTimes(1))
  expect(saveChannelPricing).toHaveBeenCalledWith(
    expect.objectContaining({
      channel_id: 11,
      allowed_groups: ['VIP2', 'VIP3'],
      model_allowed_groups: { 'doubao-seedance-2.5': ['VIP2', 'VIP3'] },
      group_ratios: { VIP2: 0.75, VIP3: 0.75 },
      group_model_ratios: {
        VIP2: { 'doubao-seedance-2.5': 0.65 },
        VIP3: { 'doubao-seedance-2.5': 0.65 },
      },
    }),
    'rev-clone-1'
  )
  expect(onCreated).toHaveBeenCalledWith('VIP3')

  useAuthStore.setState((s) => ({
    ...s,
    auth: { ...s.auth, user: prevUser },
  }))
  client.clear()
})
