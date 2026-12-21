import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useSidebarConfig } from '@/hooks/use-sidebar-config'
import { useSidebarData } from '@/hooks/use-sidebar-data'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import {
  catalog,
  guide,
  invitation,
  reminders,
  historyPath,
  visibleRoutes,
} from './access'
import { buildDirectory, accountDestinations } from './directory'

export {
  home,
  catalog,
  guide,
  invitation,
  reminders,
  historyPath,
  recentPaths,
  historyKey,
  type Entry,
} from './access'

export function useConsoleNav() {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.auth.user)
  const role = user?.role ?? ROLE.GUEST
  const configured = useSidebarConfig(useSidebarData().navGroups)
  return useMemo(() => {
    const { visible, admin } = visibleRoutes(configured, role, user)
    const groups = buildDirectory({ visible, admin }, t)
    const all = [
      ...groups.flatMap((section) => section.items),
      ...accountDestinations(visible, t),
    ]
    return {
      groups,
      all,
      visible,
      can: (path: string) =>
        path === catalog ||
        path === guide ||
        visible.has(path) ||
        all.some((entry) => entry.path === path),
    }
  }, [configured, role, t, user])
}

export function destination(path: string) {
  if (path === guide) {
    return { to: '/guide/$topic', params: { topic: 'quickstart' } }
  }
  if (path === invitation) {
    return { to: '/wallet', search: { view: 'invite' as const } }
  }
  if (path === reminders) {
    return { to: '/profile', search: { view: 'preferences' as const } }
  }
  if (path === historyPath) {
    return { to: '/wallet', search: { show_history: true } }
  }
  return { to: path }
}
