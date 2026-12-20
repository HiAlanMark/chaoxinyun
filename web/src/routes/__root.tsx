/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  notFound,
  useLocation,
  Outlet,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useEffect, useLayoutEffect } from 'react'

import { NavigationProgress } from '@/components/navigation-progress'
import { Toaster } from '@/components/ui/sonner'
import { ThemeCustomizationProvider } from '@/context/theme-customization-provider'
import { saveAffiliateCode } from '@/features/auth/lib/storage'
import { GeneralError } from '@/features/errors/general-error'
import { NotFoundError } from '@/features/errors/not-found-error'
import { getSetupStatus } from '@/features/setup/api'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import {
  bootstrapAuthentication,
  clearAuthenticatedClientState,
  clearAuthentication,
} from '@/lib/auth-session'
import { subscribeAuthSessionEvents } from '@/lib/auth-session-sync'
import { CXY_NAME } from '@/lib/cxy-brand'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'
import {
  availablePath,
  pageMeta,
  pagePath,
  updatePageHead,
} from '@/lib/site-pages'
import { statusQueryOptions } from '@/lib/status-query'
import { useAuthStore } from '@/stores/auth-store'

function DocumentHead() {
  const { pathname, searchStr } = useLocation()
  const { status } = useStatus()
  useLayoutEffect(() => {
    let active = true
    const site = status?.system_name || CXY_NAME
    const path = pagePath(pathname)
    const pricing = getModuleAccessFromStatus(status, 'pricing')
    const canIndex =
      !status?.self_use_mode_enabled &&
      status?.setup !== false &&
      (!(path.startsWith('/pricing') || path.startsWith('/guide/models/')) ||
        (pricing.enabled && !pricing.requireAuth))
    const update = async () => {
      const chapter = path.startsWith('/guide/')
        ? (await import('@/features/chaoxinyun/handbook')).handbook.find(
            (c) => c.slug === path.slice(7)
          )
        : undefined
      if (active) {
        updatePageHead(
          pageMeta(path, searchStr, site, chapter),
          site,
          typeof status?.server_address === 'string'
            ? status.server_address
            : '',
          path,
          canIndex
        )
      }
    }
    void update()
    return () => {
      active = false
    }
  }, [pathname, searchStr, status])
  return null
}
function RootComponent() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Load system configuration (logo, system name, etc.) from backend
  useSystemConfig({ autoLoad: true })

  useEffect(() => {
    const aff = new URLSearchParams(window.location.search).get('aff')?.trim()
    if (aff) {
      saveAffiliateCode(aff)
    }
  }, [])

  useEffect(
    () =>
      useAuthStore.subscribe((state, previousState) => {
        const sid = state.auth.session?.sid
        const previousSID = previousState.auth.session?.sid
        if (sid !== previousSID) {
          queryClient.clear()
        }
      }),
    [queryClient]
  )

  useEffect(
    () =>
      subscribeAuthSessionEvents((event) => {
        const currentSID = useAuthStore.getState().auth.session?.sid

        if (event.kind === 'authenticated') {
          if (event.sid === currentSID) return
          if (currentSID) {
            clearAuthentication(false)
          }
          window.location.reload()
          return
        }

        if (currentSID && event.sid === currentSID) {
          clearAuthenticatedClientState(queryClient, false)
          void navigate({ to: '/sign-in', replace: true })
        }
      }),
    [navigate, queryClient]
  )

  return (
    <ThemeCustomizationProvider>
      <DocumentHead />
      <NavigationProgress />
      <Outlet />
      <Toaster closeButton duration={5000} position='top-center' richColors />
    </ThemeCustomizationProvider>
  )
}

// 同一页面会话内避免重复检查；刷新后重新校验当前服务实例。
let setupStatusChecked = false

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
}>()({
  // 应用初始化与路由解析前统一校验会话
  beforeLoad: async ({ location, context }) => {
    const pathname = pagePath(location.pathname)
    if (!availablePath(pathname)) throw notFound()
    const auth = bootstrapAuthentication()
    if (!setupStatusChecked && pathname !== '/setup') {
      // /api/status already reports setup. Share the in-flight branding request
      // with the route guard and only ask the installer on older gateways.
      const status = await context.queryClient
        .fetchQuery(statusQueryOptions)
        .catch(() => null)
      let ready = status?.setup
      if (typeof ready !== 'boolean') {
        const check = await getSetupStatus().catch(() => null)
        if (check?.success) ready = check.data?.status
      }
      if (ready === false) throw redirect({ to: '/setup' })
      setupStatusChecked = ready === true
    }
    if (pathname === '/setup' && setupStatusChecked) throw notFound()
    await auth
  },
  component: RootComponent,
  notFoundComponent: NotFoundError,
  errorComponent: GeneralError,
})
