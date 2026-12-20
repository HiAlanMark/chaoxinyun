import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { test, expect, vi } from 'vitest'

import { NotificationPopover } from '../notification-popover'

function Center({
  filled = false,
  loading = false,
}: {
  filled?: boolean
  loading?: boolean
}) {
  const [open, setOpen] = useState(true)
  const [tab, setTab] = useState<'notice' | 'announcements'>('notice')
  return (
    <NotificationPopover
      open={open}
      onOpenChange={setOpen}
      activeTab={tab}
      onTabChange={setTab}
      unreadCount={filled ? 3 : 0}
      unreadNotice={filled ? 1 : 0}
      unreadAnnouncements={filled ? 2 : 0}
      loading={loading}
      notice={filled ? 'Service message' : ''}
      announcements={
        filled
          ? [
              { id: 1, content: 'Release note' },
              { id: 2, content: 'Status update' },
            ]
          : []
      }
    />
  )
}
test('the notification tabs share a named group and each describes its own empty state', async () => {
  const user = userEvent.setup()
  render(<Center />)
  const tabs = within(
    await screen.findByRole('tablist', { name: 'Notification center' })
  )
  expect(tabs.getAllByRole('tab')).toHaveLength(2)
  expect(tabs.getByRole('tab', { name: 'Platform notices' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  expect(screen.getByText('No service notices')).toBeVisible()
  await user.click(tabs.getByRole('tab', { name: 'Announcement history' }))
  expect(screen.getByText('No platform announcements')).toBeVisible()
  expect(screen.queryByText('No service notices')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('tablist')).toBeNull()
})
test('keyboard navigation reveals announcement content without leaking it to the other tab', async () => {
  const user = userEvent.setup()
  render(<Center filled />)
  const tabs = within(
    await screen.findByRole('tablist', { name: 'Notification center' })
  )
  expect(await screen.findByText('Service message')).toBeVisible()
  expect(screen.queryByText('Release note')).toBeNull()
  await user.click(tabs.getByRole('tab', { name: 'Platform notices' }))
  await user.keyboard('{ArrowRight}{Enter}')
  expect(await screen.findByText('Release note')).toBeVisible()
  expect(screen.getByText('Status update')).toBeVisible()
  expect(screen.queryByText('Service message')).toBeNull()
})
test('loading and a whitespace-only notice are not rendered as a blank panel', async () => {
  const onChange = vi.fn()
  const props = {
    open: true,
    onOpenChange: onChange,
    activeTab: 'notice' as const,
    onTabChange: onChange,
    unreadCount: 0,
    notice: '  ',
    announcements: [],
  }
  const view = render(<NotificationPopover {...props} loading />)
  expect(await screen.findByText('Loading...')).toBeVisible()
  view.rerender(<NotificationPopover {...props} loading={false} />)
  expect(await screen.findByText('No service notices')).toBeVisible()
})
