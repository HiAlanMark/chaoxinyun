import type { TFunction } from 'i18next'
import { expect, test } from 'vitest'

import type { NavGroup } from '@/components/layout/types'
import { ROLE } from '@/lib/roles'

import {
  catalog,
  guide,
  historyPath,
  home,
  invitation,
  reminders,
  visibleRoutes,
} from '../access'
import {
  accountDestinations,
  buildDirectory,
  selectedPath,
  isSectionCurrent,
} from '../directory'

const t = ((key: string) => key) as TFunction
const configured: NavGroup[] = [
  {
    id: 'general',
    title: 'General',
    items: [
      home,
      '/dashboard/models',
      '/keys',
      '/teams',
      '/usage-logs/common',
      '/usage-logs/task',
      '/usage-logs/audit',
      '/playground',
      '/wallet',
      '/security',
      '/profile',
    ].map((url) => ({ title: url, url })),
  },
  {
    id: 'admin',
    title: 'Admin',
    items: [
      { title: 'Channels', url: '/channels' },
      {
        title: 'Settings',
        url: '/system-settings/site',
        requiredRole: ROLE.SUPER_ADMIN,
      },
    ],
  },
]
test('a single directory holds all reachable tasks exactly once', () => {
  const root = buildDirectory(visibleRoutes(configured, ROLE.SUPER_ADMIN), t)
  const paths = [
    ...root.flatMap((g) => g.items.map((i) => i.path)),
    ...accountDestinations(
      visibleRoutes(configured, ROLE.SUPER_ADMIN).visible,
      t
    ).map((i) => i.path),
  ]
  expect(paths).not.toContain(guide)
  expect(paths).not.toContain(catalog)
  expect(
    root.find((g) => g.id === 'admin')?.items.some((i) => i.path === reminders)
  ).toBe(true)
  expect(
    buildDirectory(visibleRoutes([configured[0]], ROLE.GUEST), t).flatMap((g) =>
      g.items.map((i) => i.path)
    )
  ).not.toContain(reminders)
  expect(new Set(paths).size).toBe(paths.length)
  expect(paths).toEqual(
    expect.arrayContaining([
      home,
      '/keys',
      '/playground',
      '/usage-logs/common',
      '/usage-logs/audit',
      '/usage-logs/task',
      reminders,
      historyPath,
      invitation,
      '/channels',
      '/system-settings/site',
    ])
  )
})
test('private tasks and derived shortcuts respect both module and role limits', () => {
  const guest = buildDirectory(visibleRoutes([configured[1]], ROLE.GUEST), t)
  expect(guest).toEqual([])
  const staff = buildDirectory(visibleRoutes([configured[1]], ROLE.ADMIN), t)
  expect(staff.flatMap((g) => g.items.map((i) => i.path))).toEqual([
    '/channels',
  ])
})
test('each wallet and account view resolves to its own active link', () => {
  expect(selectedPath('/wallet', 'invite', false)).toBe(invitation)
  expect(selectedPath('/wallet/', undefined, true)).toBe(historyPath)
  expect(selectedPath('/profile', 'preferences', false)).toBe(reminders)
  expect(selectedPath('/dashboard', undefined, false)).toBe(home)
  expect(isSectionCurrent('/wallet', invitation)).toBe(true)
  expect(
    isSectionCurrent(
      '/system-settings/site',
      '/system-settings/auth/basic-auth'
    )
  ).toBe(true)
  expect(isSectionCurrent('/models/metadata', '/models/pricing')).toBe(true)
})

test('a personal sidebar has exactly seven direct entries, with contextual tools off the rail', () => {
  const groups = buildDirectory(visibleRoutes(configured, ROLE.USER), t)
  expect(groups.map((g) => g.id)).toEqual(['personal'])
  expect(groups.flatMap((g) => g.items.map((i) => i.path))).toEqual([
    home,
    '/keys',
    '/dashboard/models',
    '/usage-logs/common',
    '/teams',
    '/wallet',
    '/security',
  ])
  expect(isSectionCurrent('/security', '/profile')).toBe(true)
  expect(isSectionCurrent('/security', reminders)).toBe(false)
  expect(isSectionCurrent('/usage-logs/common', '/usage-logs/task')).toBe(true)
})
