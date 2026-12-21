import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { channelSchema } from '../../../types'
import { ChannelCredentialsDialog } from '../channel-credentials-dialog'

function mount(view: boolean, write: boolean, pool = false) {
  useAuthStore.getState().auth.setUser({
    id: 12,
    username: 'ops',
    role: 10,
    permissions: {
      admin_permissions: {
        channel: { read: true, secret_view: view, credentials_write: write },
      },
    },
  })
  const channel = channelSchema.parse({
    id: 94,
    type: 1,
    name: 'Sample',
    status: 1,
    created_time: 0,
    test_time: 0,
    response_time: 0,
    balance_updated_time: 0,
    key: 'ignored-in-list',
    base_url: 'https://example.org',
  })
  channel.channel_info.is_multi_key = pool
  const client = new QueryClient()
  const close = vi.fn()
  const patch = vi
    .spyOn(api, 'patch')
    .mockResolvedValue({ data: { success: true } })
  const post = vi.spyOn(api, 'post').mockImplementation(async (url, data) => {
    if (url === '/api/verify') {
      return {
        data: {
          success: true,
          data: {
            proof_token: 'verified',
            method: '2fa',
            scope: (data as { scope: string }).scope,
            expires_at: Math.floor(Date.now() / 1000) + 60,
          },
        },
      }
    }
    return { data: { success: true, data: { key: 'mock-provider-value' } } }
  })
  vi.spyOn(api, 'get').mockImplementation(async (_, config) => ({
    data: {
      success: true,
      data: {
        scope: (config?.params as { scope: string })?.scope,
        methods: [{ method: '2fa', available: true }],
        oauth_providers: [],
        password_encryption_enabled: false,
      },
    },
  }))
  render(
    <QueryClientProvider client={client}>
      <ChannelCredentialsDialog channel={channel} onClose={close} />
    </QueryClientProvider>
  )
  return { patch, post, close, client }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useAuthStore.getState().auth.setUser(null)
})

async function confirmIdentity() {
  const user = userEvent.setup()
  await user.type(
    await screen.findByLabelText('Authenticator code or backup code'),
    '123456'
  )
  await user.click(screen.getByRole('button', { name: 'Verify' }))
}

it.each([
  [true, false],
  [false, true],
  [true, true],
  [false, false],
])('respects view %s and change %s separately', (view, write) => {
  mount(view, write)
  expect(!!screen.queryByRole('button', { name: 'Reveal full keys' })).toBe(
    view
  )
  expect(!!screen.queryByRole('button', { name: 'Verify and save' })).toBe(
    write
  )
  expect(!!screen.queryByRole('link', { name: 'Go to account security' })).toBe(
    view || write
  )
  expect(screen.queryByDisplayValue('ignored-in-list')).toBeNull()
})

it('reveals a verified key only until hidden without populating the replacement', async () => {
  const { post, patch } = mount(true, true)
  fireEvent.click(screen.getByRole('button', { name: 'Reveal full keys' }))
  await confirmIdentity()
  expect(await screen.findByDisplayValue('mock-provider-value')).toBeVisible()
  expect(screen.getByLabelText('New key')).toHaveValue('')
  expect(post.mock.calls[1][0]).toBe('/api/channel/94/key')
  fireEvent.click(screen.getByRole('button', { name: 'Hide key' }))
  expect(screen.queryByDisplayValue('mock-provider-value')).toBeNull()
  expect(patch).not.toHaveBeenCalled()
})

it('verifies a pool rotation by digest and patches only the key without caching it', async () => {
  const { post, patch, close, client } = mount(false, true, true)
  const key = 'example-one\nexample-two'
  fireEvent.change(screen.getByLabelText('New key'), { target: { value: key } })
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }))
  await confirmIdentity()
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][1]).toMatchObject({
    scope: 'channel.credentials.write',
    context: {
      channel_id: 94,
      key_digest:
        '2bd3904922fb67eda16ee5f914d6c7aa89efc656abbff6ce2717c86ccbedfebf',
      url_digest: '',
    },
  })
  expect(JSON.stringify(post.mock.calls)).not.toContain('example-one')
  expect(patch).toHaveBeenCalledWith(
    '/api/channel/94/credentials',
    { key },
    expect.objectContaining({
      headers: { 'X-Security-Proof': 'verified' },
      singleUseAuthorization: true,
    })
  )
  expect(client.getMutationCache().getAll()).toHaveLength(0)
})

it('rejects invalid addresses and requires a replacement for write-only destination changes', () => {
  mount(false, true)
  const button = screen.getByRole('button', { name: 'Verify and save' })
  const url = screen.getByLabelText('Upstream URL')
  expect(button).toBeDisabled()
  fireEvent.change(url, { target: { value: 'https://upstream.example' } })
  expect(button).toBeDisabled()
  fireEvent.change(screen.getByLabelText('New key'), {
    target: { value: 'example-value' },
  })
  expect(button).toBeEnabled()
  for (const value of [
    'http://upstream.example',
    'https://name@upstream.example',
    'https://upstream.example?q=1',
    '',
  ]) {
    fireEvent.change(url, { target: { value } })
    expect(button).toBeDisabled()
  }
})

it('changes the URL without reading or overwriting a key for a holder of both grants', async () => {
  const { post, patch } = mount(true, true)
  const url = 'https://upstream.example/path'
  fireEvent.change(screen.getByLabelText('Upstream URL'), {
    target: { value: url },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }))
  await confirmIdentity()
  await waitFor(() => expect(patch).toHaveBeenCalledOnce())
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][1]).toMatchObject({
    context: {
      channel_id: 94,
      key_digest: '',
      url_digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    },
  })
  expect(patch.mock.calls[0][1]).toEqual({ base_url: url })
})

it('offers enrollment from the verification step when an operator has no second factor', async () => {
  const { post, patch } = mount(true, true)
  vi.mocked(api.get).mockResolvedValue({
    data: {
      success: true,
      data: {
        scope: 'channel.key.read',
        methods: [],
        oauth_providers: [],
        password_encryption_enabled: false,
      },
    },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Reveal full keys' }))
  const verify = await screen.findByRole('dialog', {
    name: 'Verify to view channel key',
  })
  await waitFor(() =>
    expect(verify.querySelector('a')).toHaveAttribute('href', '/security')
  )
  expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull()
  expect(post).not.toHaveBeenCalled()
  expect(patch).not.toHaveBeenCalled()
})
