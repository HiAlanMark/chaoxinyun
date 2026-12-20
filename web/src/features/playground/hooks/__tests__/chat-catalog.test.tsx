import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

import { getUserModels } from '../../api'
import { loadMessages } from '../../lib'
import { usePlaygroundOptions } from '../use-playground-options'
import { usePlaygroundState } from '../use-playground-state'

vi.mock('@/lib/api', () => ({ api: { get: vi.fn() } }))
const get = vi.mocked(api.get)
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 60000 } },
})
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
)
function data(value: unknown) {
  return { data: { success: true, data: value } }
}
function account(id: number) {
  useAuthStore
    .getState()
    .auth.setUser({ id, username: `demo${id}`, role: 1, group: 'team' })
}
function load(requestedModel?: string) {
  account(1)
  return renderHook(
    () => {
      const { config, updateConfig } = usePlaygroundState()
      const options = usePlaygroundOptions({
        currentGroup: config.group,
        currentModel: config.model,
        requestedModel,
        updateConfig,
      })
      return { ...options, config, updateConfig }
    },
    { wrapper }
  )
}
const groups = { default: { ratio: 1 }, team: { ratio: 1 } }
afterEach(() => {
  client.clear()
  useAuthStore.getState().auth.reset()
  localStorage.clear()
  vi.resetAllMocks()
})

it('persists pending messages to their author even if the account changes before unmount', async () => {
  account(1)
  const { result, unmount } = renderHook(() => usePlaygroundState())
  await waitFor(() => expect(result.current.isLoadingMessages).toBe(false))
  act(() =>
    result.current.updateMessages([
      {
        key: 'draft',
        from: 'user',
        versions: [{ id: 'v1', content: 'original session' }],
      },
    ])
  )
  act(() => account(2))
  unmount()
  expect(loadMessages()).toBeNull()
  account(1)
  expect(loadMessages()?.[0].versions[0].content).toBe('original session')
})

it('requests only chat-completion models for the selected billing group', async () => {
  get.mockResolvedValueOnce(data(['qwen']))
  expect(await getUserModels('team')).toEqual([
    { value: 'qwen', label: 'qwen' },
  ])
  expect(get).toHaveBeenCalledWith(
    '/api/user/models',
    expect.objectContaining({ params: { group: 'team', capability: 'chat' } })
  )
})
it('prefers the account group and honors an eligible deep link once', async () => {
  get
    .mockResolvedValueOnce(data(groups))
    .mockResolvedValueOnce(data(['first', 'target']))
  const { result } = load('target')
  await waitFor(() => expect(result.current.config.model).toBe('target'))
  expect(result.current.config.group).toBe('team')
  expect(result.current.ready).toBe(true)
  act(() => result.current.updateConfig('model', 'first'))
  expect(result.current.config.model).toBe('first')
})
it('clears stale options across groups and lets users recover after a failed request', async () => {
  get
    .mockResolvedValueOnce(data(groups))
    .mockResolvedValueOnce(data(['qwen']))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(data([]))
  const { result } = load('happywan')
  await waitFor(() => expect(result.current.config.model).toBe('qwen'))
  expect(result.current.requestUnavailable).toBe(true)
  act(() => result.current.updateConfig('group', 'default'))
  expect(result.current.ready).toBe(false)
  expect(result.current.models).toEqual([])
  await waitFor(() => expect(result.current.failed).toBe(true))
  act(() => result.current.retry())
  await waitFor(() => expect(result.current.failed).toBe(false))
  await waitFor(() => expect(result.current.config.model).toBe(''))
  expect(result.current.ready).toBe(false)
  expect(result.current.groups).toHaveLength(2)
})
it('offers an explicit switch to an authorized default group when the selected group has no chat models', async () => {
  get
    .mockResolvedValueOnce(data(groups))
    .mockResolvedValueOnce(data([]))
    .mockResolvedValueOnce(data(['qwen']))
  const { result } = load()
  await waitFor(() =>
    expect(result.current.switchToDefault).toBeTypeOf('function')
  )
  expect(result.current.ready).toBe(false)
  expect(result.current.config.group).toBe('team')
  act(() => result.current.switchToDefault?.())
  await waitFor(() => expect(result.current.config.model).toBe('qwen'))
  expect(result.current.config.group).toBe('default')
  expect(result.current.switchToDefault).toBeUndefined()
})

it('does not offer the default group without access', async () => {
  get
    .mockResolvedValueOnce(data({ team: groups.team }))
    .mockResolvedValueOnce(data([]))
  const { result } = load()
  await waitFor(() => expect(result.current.config.group).toBe('team'))
  await waitFor(() => expect(result.current.isLoadingModels).toBe(false))
  expect(result.current.ready).toBe(false)
  expect(result.current.switchToDefault).toBeUndefined()
})

it('does not reuse cached models when a different user is in the same group', async () => {
  get
    .mockResolvedValueOnce(data(groups))
    .mockResolvedValueOnce(data(['A']))
    .mockResolvedValueOnce(data(groups))
    .mockResolvedValueOnce(data(['B']))
  const { result } = load()
  await waitFor(() => expect(result.current.config.model).toBe('A'))
  act(() => account(2))
  expect(result.current.ready).toBe(false)
  expect(result.current.models).toEqual([])
  await waitFor(() => expect(result.current.config.model).toBe('B'))
})
