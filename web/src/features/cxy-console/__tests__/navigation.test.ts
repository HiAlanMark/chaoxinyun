import type { TFunction } from 'i18next'
import { expect, test } from 'vitest'

import type { NavGroup } from '@/components/layout/types'
import { canOpenOperation, hasOperation } from '@/lib/admin-permissions'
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

test('the personal rail puts the playground right after API keys', () => {
  const groups = buildDirectory(visibleRoutes(configured, ROLE.USER), t)
  expect(groups.map((g) => g.id)).toEqual(['personal'])
  expect(groups.flatMap((g) => g.items.map((i) => i.path))).toEqual([
    home,
    '/keys',
    '/playground',
    '/media-library',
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

test('platform menus and direct links follow individual operation grants', () => {
  const account = (role: number, operations: Record<string, boolean>) => ({
    id: 81,
    username: 'scope-check',
    role,
    permissions: { admin_permissions: { operations } },
  })
  const user = account(ROLE.ADMIN, {
    pricing: true,
    groups: false,
    announcements: true,
  })
  const paths = buildDirectory(visibleRoutes(configured, user.role, user), t)
    .find((s) => s.id === 'admin')
    ?.items.map((i) => i.path)
  expect(paths).not.toContain('/media-admin')
  expect(
    visibleRoutes(
      configured,
      ROLE.ADMIN,
      account(ROLE.ADMIN, { usage: true })
    ).visible.has('/media-admin')
  ).toBe(true)
  expect(paths).toContain('/operations/pricing')
  expect(paths).toContain('/operations/announcements')
  expect(paths).not.toContain('/operations/groups')
  expect(paths).not.toContain('/system-settings/site')
  expect(hasOperation(user, 'usage')).toBe(false)
  expect(hasOperation(account(ROLE.ADMIN, { usage: true }), 'usage')).toBe(true)
  expect(canOpenOperation(user, 'pricing')).toBe(true)
  expect(canOpenOperation(user, 'groups')).toBe(false)
  expect(
    canOpenOperation(account(ROLE.USER, { pricing: true }), 'pricing')
  ).toBe(false)
  expect(canOpenOperation(account(ROLE.SUPER_ADMIN, {}), 'groups')).toBe(true)
  expect(canOpenOperation(account(ROLE.SUPER_ADMIN, {}), 'constructor')).toBe(
    false
  )
  expect(canOpenOperation(null, 'pricing')).toBe(false)
})

test('a pricing-only administrator can open pricing without another admin menu', () => {
  const user = {
    id: 82,
    username: 'pricing-only',
    role: ROLE.ADMIN,
    permissions: { admin_permissions: { operations: { pricing: true } } },
  }
  const routes = visibleRoutes(
    configured.filter((g) => g.id !== 'admin'),
    user.role,
    user
  )
  expect(routes.admin.map((item) => item.path)).toEqual(['/operations/pricing'])
  expect(routes.visible.has('/operations/pricing')).toBe(true)
  expect(routes.visible.has('/media-admin')).toBe(false)
})

test('deduplicates /operations/groups in sidebar when /operations/pricing is visible, while preserving it for groups-only admins', () => {
  const superUser = {
    id: 1,
    username: 'root',
    role: ROLE.SUPER_ADMIN,
  }
  const superAdminItems =
    buildDirectory(
      visibleRoutes(configured, ROLE.SUPER_ADMIN, superUser),
      t
    ).find((s) => s.id === 'admin')?.items ?? []
  const superPaths = superAdminItems.map((i) => i.path)
  expect(superPaths).toContain('/operations/pricing')
  expect(superPaths).not.toContain('/operations/groups')
  expect(isSectionCurrent('/operations/pricing', '/operations/groups')).toBe(
    true
  )

  const groupsOnlyUser = {
    id: 83,
    username: 'groups-only',
    role: ROLE.ADMIN,
    permissions: {
      admin_permissions: { operations: { pricing: false, groups: true } },
    },
  }
  const groupsOnlyPaths =
    buildDirectory(
      visibleRoutes(configured, groupsOnlyUser.role, groupsOnlyUser),
      t
    )
      .find((s) => s.id === 'admin')
      ?.items.map((i) => i.path) ?? []
  expect(groupsOnlyPaths).toContain('/operations/groups')
  expect(groupsOnlyPaths).not.toContain('/operations/pricing')
})
