import { describe, expect, test } from 'vitest'

import type { NavGroup } from '@/components/layout/types'
import { API_KEY_STATUS } from '@/features/keys/constants'
import { apiKeySchema } from '@/features/keys/types'
import { resolveLegacyRoute } from '@/lib/legacy-route'
import { ROLE } from '@/lib/roles'

import {
  catalog,
  guide,
  historyKey,
  home,
  recentPaths,
  visibleRoutes,
} from '../access'
import { effectiveKeys } from '../key-state'

describe('Console navigation', () => {
  test('keeps user service pages independent of legacy admin shortcuts', () => {
    for (const path of [catalog, guide]) {
      expect(resolveLegacyRoute(path)).toBeNull()
    }
    expect(resolveLegacyRoute('/console/models')).toBe('/models')
  })
  test('removes unavailable and privileged links, including whole admin groups', () => {
    const config: NavGroup[] = [
      {
        id: 'user',
        title: 'User',
        items: [
          { title: 'Keys', url: '/keys' },
          {
            title: 'Root',
            url: '/system-settings',
            requiredRole: ROLE.SUPER_ADMIN,
          },
        ],
      },
      {
        id: 'admin',
        title: 'Admin',
        items: [
          { title: 'Models', url: '/models' },
          {
            title: 'Root',
            url: '/system-settings',
            requiredRole: ROLE.SUPER_ADMIN,
          },
        ],
      },
    ]
    const user = visibleRoutes(config, ROLE.USER)
    expect(user.admin).toEqual([])
    expect([...user.visible]).toEqual(['/keys', '/media-library'])
    expect(visibleRoutes(config, ROLE.ADMIN).admin).toEqual([
      { path: '/models', label: 'Models' },
    ])
    expect(
      visibleRoutes(config, ROLE.SUPER_ADMIN).visible.has('/system-settings')
    ).toBe(true)
    expect(visibleRoutes([], ROLE.SUPER_ADMIN).admin).toEqual([])
  })
  test('isolates recent pages by account and rejects tampered, sensitive or hidden paths', () => {
    const allowed = [home, '/keys', '/profile', guide, catalog, '/wallet']
    expect(historyKey(1)).not.toBe(historyKey(2))
    const raw = JSON.stringify([
      '/keys?token=secret',
      home,
      42,
      '/profile',
      '/admin',
      '/profile',
      '/keys',
      guide,
      catalog,
      '/wallet',
    ])
    expect(recentPaths(raw, allowed, catalog)).toEqual([
      catalog,
      '/profile',
      '/keys',
      guide,
    ])
    expect(recentPaths(raw, ['/keys'])).toEqual(['/keys'])
    expect(recentPaths('bad', allowed)).toEqual([])
    expect(recentPaths('{}', allowed, '/profile')).toEqual(['/profile'])
  })
})

describe('Derived key state', () => {
  const key = apiKeySchema.parse({
    id: 1,
    name: 'example',
    key: 'masked',
    status: API_KEY_STATUS.ENABLED,
    remain_quota: 10,
    used_quota: 0,
    unlimited_quota: false,
    created_time: 10,
    accessed_time: 10,
    expired_time: -1,
    model_limits_enabled: false,
  })
  test('distinguishes key creation from use without changing cached data', () => {
    const result = effectiveKeys(
      [key, { ...key, used_quota: 1 }, { ...key, accessed_time: 11 }],
      30
    )
    expect(result.map((item) => item.accessed_time)).toEqual([0, 10, 11])
    expect(key.accessed_time).toBe(10)
  })
  test('preserves manual restrictions and unlimited quotas, expiration precedes quota', () => {
    const zero = { ...key, remain_quota: 0 }
    const elapsed = { ...zero, expired_time: 29 }
    const rows = effectiveKeys(
      [
        zero,
        elapsed,
        { ...elapsed, status: API_KEY_STATUS.DISABLED },
        { ...zero, unlimited_quota: true },
        { ...key, expired_time: 30 },
      ],
      30
    )
    expect(rows.map((item) => item.status)).toEqual([4, 3, 2, 1, 1])
    expect(key.status).toBe(API_KEY_STATUS.ENABLED)
  })
})
