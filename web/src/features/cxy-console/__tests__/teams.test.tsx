import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { readTeams } from '../team-api'
import { TeamPage } from '../teams'

vi.mock('../team-api', () => ({ readTeams: vi.fn() }))
vi.mock('@/stores/auth-store', () => ({
  useAuthStore: (select: (s: { auth: { user: { id: number } } }) => unknown) =>
    select({ auth: { user: { id: 1 } } }),
}))

function renderTeam(owner: boolean) {
  const active = { id: 1, name: 'Product', created_at: 1 }
  vi.mocked(readTeams).mockResolvedValue({
    active,
    teams: [active],
    members: [
      {
        id: 1,
        alias: 'Taylor',
        owner,
        manager: false,
        self: true,
        created_at: 1,
      },
      {
        id: 2,
        alias: 'Jordan',
        owner: !owner,
        manager: false,
        self: false,
        created_at: 2,
      },
    ],
    invitations: [{ id: 42, created_at: 3, expires_at: 86403 }],
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TeamPage />
    </QueryClientProvider>
  )
}

test('team tables label each group, filter members independently and keep invitation actions available', async () => {
  const user = userEvent.setup()
  renderTeam(true)
  const members = within(
    await screen.findByRole('table', { name: 'Team members' })
  )
  expect(members.getByRole('columnheader', { name: 'Role' })).toBeVisible()
  expect(members.getByRole('button', { name: 'Remove member' })).toBeVisible()
  const invites = within(
    screen.getByRole('table', { name: 'Pending invitations' })
  )
  expect(
    invites.getByRole('columnheader', { name: 'Expires at' })
  ).toBeVisible()
  await user.type(screen.getByRole('searchbox'), 'Taylor')
  expect(members.queryByText('Jordan')).not.toBeInTheDocument()
  expect(
    invites.getByRole('button', { name: 'Revoke invitation' })
  ).toBeVisible()
  await user.type(screen.getByRole('searchbox'), 'z')
  expect(screen.getByRole('status')).toHaveTextContent(
    'No matching team members.'
  )
})

test('a regular member has no actions column or invitation table', async () => {
  renderTeam(false)
  const members = within(
    await screen.findByRole('table', { name: 'Team members' })
  )
  expect(
    members.queryByRole('columnheader', { name: 'Actions' })
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('table', { name: 'Pending invitations' })
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Remove member' })
  ).not.toBeInTheDocument()
})
