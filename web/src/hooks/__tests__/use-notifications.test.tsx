import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'

import { useNotificationStore } from '@/stores/notification-store'

import { useNotifications } from '../use-notifications'

const feed = vi.hoisted(() => ({
  announcements_enabled: true,
  announcements: [] as { id: number; content: string }[],
}))

vi.mock('@/hooks/use-status', () => ({
  useStatus: () => ({ status: feed, loading: false }),
}))
vi.mock('@/lib/api', () => ({
  getNotice: vi.fn(),
}))

function center() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  client.setQueryData(['notice'], {
    success: true,
    data: 'Scheduled maintenance',
  })
  return renderHook(() => useNotifications(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
}

afterEach(() => {
  feed.announcements = []
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
  })
})

test('reading each tab clears only that tab and updates the total without a reload', () => {
  feed.announcements = [{ id: 1, content: 'Updated model catalog' }]
  const { result, rerender } = center()
  expect(result.current.unreadCount).toBe(2)
  act(() => result.current.setPopoverOpen(true))
  expect(result.current.activeTab).toBe('notice')
  expect(result.current.unreadNoticeCount).toBe(0)
  expect(result.current.unreadAnnouncementsCount).toBe(1)
  act(() => result.current.setActiveTab('announcements'))
  expect(result.current.unreadAnnouncementsCount).toBe(0)
  expect(result.current.unreadCount).toBe(0)
  act(() => result.current.closePopover())
  feed.announcements = [{ id: 2, content: 'New region' }, ...feed.announcements]
  rerender()
  expect(result.current.unreadCount).toBe(1)
  act(() => result.current.setPopoverOpen(true))
  expect(result.current.activeTab).toBe('announcements')
  expect(result.current.unreadCount).toBe(0)
})

test('announcements arriving in a visible tab are read but hidden updates are kept', () => {
  const { result, rerender } = center()
  act(() => result.current.openPopover('announcements'))
  feed.announcements = [{ id: 3, content: 'First notice' }]
  rerender()
  expect(result.current.unreadNoticeCount).toBe(1)
  expect(result.current.unreadAnnouncementsCount).toBe(0)
  act(() => result.current.setActiveTab('notice'))
  feed.announcements = [
    ...feed.announcements,
    { id: 4, content: 'New announcement' },
  ]
  rerender()
  expect(result.current.unreadNoticeCount).toBe(0)
  expect(result.current.unreadAnnouncementsCount).toBe(1)
})
