import type { NavGroup } from '@/components/layout/types'
import {
  canOpenOperation,
  hasOperation,
  operationPages,
} from '@/lib/admin-permissions'
import { ROLE } from '@/lib/roles'
import type { AuthUser } from '@/stores/auth-store'

export type Entry = { path: string; label: string }
export const home = '/dashboard/overview'
export const catalog = '/market'
export const guide = '/guide/quickstart'
export const invitation = '/wallet?view=invite'
export const reminders = '/profile?view=preferences'
export const historyPath = '/wallet?show_history=true'
export const historyKey = (id: number) => `cxy:recent:${id}`

// History contains only recognized route identifiers. Never persist search strings,
// model prompts, tokens, or other user-controlled values in recent destinations.
export function recentPaths(
  raw: string | null,
  allowed: string[],
  current?: string
) {
  let paths: unknown
  try {
    paths = JSON.parse(raw || '[]')
  } catch {
    paths = []
  }
  const rows: unknown[] = Array.isArray(paths) ? paths : []
  if (current) rows.unshift(current)
  return [
    ...new Set(
      rows.filter(
        (value): value is string =>
          typeof value === 'string' && allowed.includes(value) && value !== home
      )
    ),
  ].slice(0, 4)
}

export function visibleRoutes(
  configured: NavGroup[],
  role: number,
  user?: AuthUser | null
) {
  const visible = new Set<string>()
  const admin: Entry[] = []
  for (const group of configured) {
    if (group.id === 'admin' && role < ROLE.ADMIN) continue
    for (const item of group.items) {
      if (item.requiredRole !== undefined && role < item.requiredRole) continue
      if (!('url' in item) || !item.url) continue
      const path = String(item.url)
      visible.add(path)
      if (group.id === 'admin') admin.push({ path, label: item.title })
    }
  }
  if (role >= ROLE.ADMIN && admin.length) {
    for (const [section, label] of Object.entries(operationPages)) {
      if (!canOpenOperation(user, section)) continue
      const path = `/operations/${section}`
      visible.add(path)
      admin.push({ path, label })
    }
  }
  if (role >= ROLE.USER && configured.some((g) => g.id !== 'admin')) {
    visible.add('/media-library')
  }
  if (role >= ROLE.ADMIN && hasOperation(user, 'usage')) {
    visible.add('/media-admin')
    admin.push({ path: '/media-admin', label: 'Media administration' })
  }
  return { visible, admin }
}
