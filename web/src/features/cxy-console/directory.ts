import type { TFunction } from 'i18next'
import {
  Boxes,
  FolderOpen,
  Tags,
  Megaphone,
  Group,
  ChartNoAxesCombined,
  CircleUserRound,
  ClipboardCheck,
  FileClock,
  Gift,
  History,
  KeyRound,
  LayoutDashboard,
  Network,
  NotebookTabs,
  PackageOpen,
  Plug,
  Route,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  SquareTerminal,
  Ticket,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

import {
  historyPath,
  home,
  invitation,
  reminders,
  type Entry,
  type visibleRoutes,
} from './access'

export type DirectoryItem = Entry & { icon: LucideIcon }
export type DirectorySection = {
  id: string
  title: string
  items: DirectoryItem[]
}

export const CORE_ADMIN_PATHS = new Set<string>([
  '/operations/pricing',
  '/operations/groups',
  '/channels',
  '/models/metadata',
  '/users',
  '/media-admin',
  '/operations/announcements',
])

const CORE_ADMIN_ORDER = [...CORE_ADMIN_PATHS]

export function buildDirectory(
  { visible, admin }: ReturnType<typeof visibleRoutes>,
  t: TFunction
): DirectorySection[] {
  const entries = (items: [string, string, LucideIcon, string?][]) =>
    items
      .filter(([path, , , required]) => visible.has(required ?? path))
      .map(([path, label, icon]) => ({ path, label, icon }))
  const administration: Record<string, [string, LucideIcon]> = {
    '/media-admin': [t('Media administration'), FolderOpen],
    '/operations/pricing': [t('Edit model prices'), Tags],
    '/operations/groups': [t('Manage model groups'), Group],
    '/operations/announcements': [t('Manage announcements'), Megaphone],
    '/channels': [t('Channel management'), Network],
    '/models/metadata': [t('Model management'), Boxes],
    '/users': [t('Team users'), UsersRound],
    '/redemption-codes': [t('Redemption Codes'), Ticket],
    '/subscriptions': [t('Subscription management'), NotebookTabs],
    '/system-info': [t('System Info'), Server],
    '/task-plugins': [t('Plugins'), Plug],
    '/request-processing': [t('Request processing'), Route],
    '/system-settings/site': [t('System Settings'), Settings],
  }
  const rawAdminItems: DirectoryItem[] = [
    ...(admin.length
      ? entries([['/usage-logs/audit', t('Audit logs'), ClipboardCheck]])
      : []),
    ...admin
      .filter(
        ({ path }) =>
          !(path === '/operations/groups' && visible.has('/operations/pricing'))
      )
      .map(({ path, label }) => {
        const [name, icon] = administration[path] ?? [label, PackageOpen]
        return { path, label: name, icon }
      }),
    ...(admin.length && visible.has('/profile')
      ? [
          {
            path: reminders,
            label: t('Notification preferences'),
            icon: SlidersHorizontal,
          },
        ]
      : []),
  ]
  const sortedAdminItems = [...rawAdminItems].sort((a, b) => {
    const idxA = CORE_ADMIN_ORDER.indexOf(a.path)
    const idxB = CORE_ADMIN_ORDER.indexOf(b.path)
    if (idxA !== -1 && idxB !== -1) return idxA - idxB
    if (idxA !== -1) return -1
    if (idxB !== -1) return 1
    return 0
  })
  return [
    {
      id: 'personal',
      title: t('Console'),
      items: entries([
        [home, t('Account overview'), LayoutDashboard],
        ['/keys', t('Developer API keys'), KeyRound],
        ['/playground', t('Playground'), SquareTerminal],
        ['/media-library', t('Media library'), FolderOpen],
        ['/dashboard/models', t('Token usage'), ChartNoAxesCombined],
        ['/usage-logs/common', t('Request logs'), FileClock],
        ['/teams', t('Team management'), UsersRound],
        ['/wallet', t('Financial center'), Wallet],
        ['/security', t('Account protection'), ShieldCheck],
      ]),
    },
    {
      id: 'admin',
      title: t('Platform management'),
      items: sortedAdminItems,
    },
  ].filter((section) => section.items.length)
}

// Destinations inside an account page are not additional sidebar entries.
export function accountDestinations(
  visible: Set<string>,
  t: TFunction
): DirectoryItem[] {
  const paths: [string, string, LucideIcon, string?][] = [
    ['/usage-logs/task', t('Task logs'), FileClock],
    ['/profile', t('Account management'), CircleUserRound],
    [historyPath, t('Top-up history'), History, '/wallet'],
    [invitation, t('Invite and earn'), Gift, '/wallet'],
  ]
  return paths
    .filter(([path, , , required]) => visible.has(required ?? path))
    .map(([path, label, icon]) => ({ path, label, icon }))
}

export function selectedPath(
  pathname: string,
  view: unknown,
  history: unknown
) {
  const path = pathname.replace(/\/$/, '')
  if (path === '/dashboard') return home
  if (path === '/wallet') {
    if (view === 'invite') return invitation
    if (history === true || history === 'true') return historyPath
  }
  if (path === '/profile' && view === 'preferences') return reminders
  return path
}

export function isSectionCurrent(path: string, current: string) {
  if (
    path === '/wallet' &&
    (current === historyPath || current === invitation)
  ) {
    return true
  }
  if (path === '/security' && current === '/profile') return true
  if (
    path === '/usage-logs/common' &&
    (current === '/usage-logs/task' || current === '/usage-logs/drawing')
  ) {
    return true
  }
  if (path === '/operations/pricing' && current === '/operations/groups') {
    return true
  }
  if (path === '/system-settings/site') {
    return current.startsWith('/system-settings/')
  }
  if (path === '/models/metadata') return current.startsWith('/models/')
  if (path === '/dashboard/models') {
    return current.startsWith('/dashboard/') && current !== home
  }
  if (path === '/usage-logs/task' && current === '/usage-logs/drawing') {
    return true
  }
  return current === path || current.startsWith(`${path}/`)
}
