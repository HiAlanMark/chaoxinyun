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

import { ManagedChannelDialog } from '../managed-channel-dialog'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useAuthStore.getState().auth.setUser(null)
})
function mount(remove = false) {
  useAuthStore.getState().auth.setUser({
    id: 26,
    role: 10,
    username: 'test',
    permissions: {
      admin_permissions: {
        channel: { read: true, create: !remove, delete: remove },
      },
    },
  })
  const client = new QueryClient()
  const close = vi.fn()
  const post = vi.spyOn(api, 'post').mockImplementation(async (path, body) => {
    if (path === '/api/verify') {
      return {
        data: {
          success: true,
          data: {
            proof_token: 'proof',
            scope: (body as { scope: string }).scope,
            method: '2fa',
            expires_at: Math.floor(Date.now() / 1000) + 60,
          },
        },
      }
    }
    return { data: { success: true } }
  })
  const del = vi
    .spyOn(api, 'delete')
    .mockResolvedValue({ data: { success: true } })
  vi.spyOn(api, 'get').mockImplementation(async (path, cfg) => {
    if (path === '/api/channel/default_base_urls') {
      return { data: { success: true, data: { 1: 'https://example.org' } } }
    }
    return {
      data: {
        success: true,
        data: {
          scope: (cfg?.params as { scope: string })?.scope,
          methods: [{ method: '2fa', available: true }],
          oauth_providers: [],
          password_encryption_enabled: false,
        },
      },
    }
  })
  render(
    <QueryClientProvider client={client}>
      <ManagedChannelDialog
        channel={remove ? { id: 14, name: 'My channel' } : null}
        onClose={close}
      />
    </QueryClientProvider>
  )
  return { del, post, close }
}
async function verify() {
  const user = userEvent.setup()
  await user.type(
    await screen.findByLabelText('Authenticator code or backup code'),
    '123456'
  )
  await user.click(screen.getByRole('button', { name: 'Verify' }))
}
it('binds creation to exactly one payload and keeps secrets out of verification', async () => {
  const { post, close } = mount()
  fireEvent.change(screen.getByLabelText('Channel name'), {
    target: { value: 'Demo' },
  })
  fireEvent.change(screen.getByLabelText('Models'), {
    target: { value: 'chat-1, chat-2' },
  })
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'test-value' },
  })
  fireEvent.change(screen.getByLabelText('Upstream URL'), {
    target: { value: 'https://example.org' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Verify and create' }))
  await verify()
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(post.mock.calls[0][1]).toMatchObject({
    scope: 'channel.create',
    context: { request_digest: expect.stringMatching(/^[a-f0-9]{64}$/) },
  })
  expect(JSON.stringify(post.mock.calls[0][1])).not.toContain('test-value')
  expect(post.mock.calls[1][0]).toBe('/api/channel/managed')
  expect(JSON.parse(post.mock.calls[1][1] as string)).toMatchObject({
    type: 1,
    key: 'test-value',
    group: 'default',
    models: 'chat-1,chat-2',
  })
  expect(post.mock.calls[1][2]).toMatchObject({
    headers: { 'X-Security-Proof': 'proof' },
    singleUseAuthorization: true,
  })
})
it('uses a deletion proof scoped to the selected ID', async () => {
  const { post, del, close } = mount(true)
  expect(screen.queryByLabelText('API key')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Verify and delete' }))
  expect(del).not.toHaveBeenCalled()
  await verify()
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(post.mock.calls[0][1]).toMatchObject({
    scope: 'channel.delete',
    context: { channel_id: 14 },
  })
  expect(del).toHaveBeenCalledWith(
    '/api/channel/managed/14',
    expect.objectContaining({
      headers: { 'X-Security-Proof': 'proof' },
      singleUseAuthorization: true,
    })
  )
})
