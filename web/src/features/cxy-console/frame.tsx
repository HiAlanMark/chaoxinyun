import { Link, useLocation } from '@tanstack/react-router'
import { ArrowLeft, ChevronDown, Settings, X } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { NavGroup } from '@/components/layout/components/nav-group'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Sidebar,
  SidebarContent,
  SidebarInset,
  useSidebar,
} from '@/components/ui/sidebar'
import { MainLinks } from '@/features/chaoxinyun/navigation'
import { useSidebarView } from '@/hooks/use-sidebar-view'
import { useStatus } from '@/hooks/use-status'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

import { ConsoleHeader, SidebarToggle } from './console-header'
import {
  CORE_ADMIN_PATHS,
  isSectionCurrent,
  selectedPath,
  type DirectorySection,
  type DirectoryItem,
} from './directory'
import {
  destination,
  useConsoleNav,
  historyKey,
  home,
  recentPaths,
} from './navigation'
import { SectionContext, describeSection } from './section-context'

import './console.css'
import './workspace.css'
import '@/styles/console-controls.css'
import '@/styles/console-tables.css'
import '@/styles/console-admin.css'

function RailLink({ item, current }: { item: DirectoryItem; current: string }) {
  const active = isSectionCurrent(item.path, current)
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  return (
    <Link
      ref={ref}
      {...destination(item.path)}
      className='cxc-rail-link'
      aria-current={active ? 'page' : undefined}
      data-chosen={active}
    >
      <item.icon size={17} strokeWidth={1.8} />
      <span className='cxc-truncate'>{item.label}</span>
    </Link>
  )
}

function RailGroup(props: { group: DirectorySection; current: string }) {
  const { group, current } = props
  const { t } = useTranslation()
  const active = group.items.some((i) => isSectionCurrent(i.path, current))
  const [choice, setChoice] = useState<{ path: string; value: boolean }>()
  const [moreChoice, setMoreChoice] = useState<{
    path: string
    value: boolean
  }>()
  const open = choice?.path === current ? choice.value : active
  if (group.id === 'personal') {
    return (
      <div className='cxc-rail-personal'>
        {group.items.map((item) => (
          <RailLink item={item} key={item.path} current={current} />
        ))}
      </div>
    )
  }
  const primaryItems =
    group.id === 'admin'
      ? group.items.filter((i) => CORE_ADMIN_PATHS.has(i.path))
      : group.items
  const secondaryItems =
    group.id === 'admin'
      ? group.items.filter((i) => !CORE_ADMIN_PATHS.has(i.path))
      : []
  const secondaryActive = secondaryItems.some((i) =>
    isSectionCurrent(i.path, current)
  )
  const moreOpen =
    moreChoice?.path === current ? moreChoice.value : secondaryActive
  const shouldSplitAdmin =
    group.id === 'admin' && primaryItems.length > 0 && secondaryItems.length > 0

  return (
    <Collapsible
      open={open}
      onOpenChange={(value) => setChoice({ path: current, value })}
      className='cxc-rail-section'
      data-active={active}
    >
      <CollapsibleTrigger
        className='cxc-rail-title'
        render={<Button variant='ghost' />}
      >
        {group.title}
        <ChevronDown size={14} />
      </CollapsibleTrigger>
      <CollapsibleContent className='cxc-rail-list'>
        {shouldSplitAdmin ? (
          <>
            {primaryItems.map((item) => (
              <RailLink item={item} key={item.path} current={current} />
            ))}
            <Collapsible
              open={moreOpen}
              onOpenChange={(value) => setMoreChoice({ path: current, value })}
              className='mt-1 border-t border-border/50 pt-1'
            >
              <CollapsibleTrigger
                className='text-muted-foreground hover:text-foreground flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors'
                render={<Button variant='ghost' size='sm' />}
              >
                <span>{t('Advanced & system tools')}</span>
                <ChevronDown
                  size={13}
                  className={
                    moreOpen
                      ? 'rotate-180 transition-transform'
                      : 'transition-transform'
                  }
                />
              </CollapsibleTrigger>
              <CollapsibleContent className='cxc-rail-list pt-0.5'>
                {secondaryItems.map((item) => (
                  <RailLink item={item} key={item.path} current={current} />
                ))}
              </CollapsibleContent>
            </Collapsible>
          </>
        ) : (
          group.items.map((item) => (
            <RailLink item={item} key={item.path} current={current} />
          ))
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function ConsoleFrame({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  // Portals mount outside the sidebar provider. Restore the public theme on exit.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-cxy-console', '')
    return () => root.removeAttribute('data-cxy-console')
  }, [])
  const nav = useConsoleNav()
  const { status } = useStatus()
  const [allAt, setAllAt] = useState<string>()
  const { view, navGroups } = useSidebarView()
  const userId = useAuthStore((s) => s.auth.user?.id)
  const { open, isMobile, setOpenMobile } = useSidebar()
  const current = useLocation({
    select: (l) =>
      selectedPath(
        l.pathname,
        'view' in l.search ? l.search.view : undefined,
        'show_history' in l.search ? l.search.show_history : false
      ),
  })
  const overview = current === home
  const active = nav.groups.find((g) =>
    g.items.some((i) => isSectionCurrent(i.path, current))
  )
  const matched =
    nav.all.find((item) => item.path === current) ??
    active?.items.find((i) => isSectionCurrent(i.path, current))
  const description = matched && describeSection(matched.path, t)
  const area = active?.id ?? 'develop'
  const settings = view && area === 'admin'
  const showSettings = settings && allAt !== current
  const allowed = nav.all.map((i) => i.path).join('|')
  useEffect(() => {
    setOpenMobile(false)
    if (!userId || overview) return
    try {
      const key = historyKey(userId)
      const next = recentPaths(
        localStorage.getItem(key),
        allowed.split('|'),
        current
      )
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Local storage is optional. */
    }
  }, [userId, allowed, current, overview, setOpenMobile])

  return (
    <>
      <ConsoleHeader />
      {!open && <SidebarToggle />}
      <div className='flex min-h-0 w-full flex-1'>
        <Sidebar variant='sidebar' collapsible='offcanvas'>
          <SidebarContent className='cxc-side'>
            {isMobile && (
              <div className='cxc-mobile-top'>
                <span>{t('Console')}</span>
                <Button
                  variant='ghost'
                  size='icon'
                  aria-label={t('Close')}
                  onClick={() => setOpenMobile(false)}
                >
                  <X />
                </Button>
              </div>
            )}
            <nav aria-label={t('Console navigation')} className='cxc-directory'>
              {showSettings ? (
                <div className='cxc-settings-rail'>
                  <Button
                    variant='ghost'
                    className='cxc-back-menu'
                    onClick={() => setAllAt(current)}
                  >
                    <ArrowLeft size={15} />
                    {t('All console tools')}
                  </Button>
                  <h2>
                    <Settings size={17} />
                    {t('System Settings')}
                  </h2>
                  <div className='cxc-subnav'>
                    {navGroups.map((g) => (
                      <NavGroup key={g.id ?? g.title} {...g} />
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  {settings && (
                    <Button
                      variant='ghost'
                      className='cxc-back-menu'
                      onClick={() => setAllAt(undefined)}
                    >
                      <Settings size={15} />
                      {t('Settings directory')}
                    </Button>
                  )}
                  {nav.groups.map((group) => (
                    <RailGroup group={group} current={current} key={group.id} />
                  ))}
                </>
              )}
            </nav>
            <div className='cxc-rail-foot'>
              {isMobile && (
                <nav
                  aria-label={t('Main navigation')}
                  className='cxc-mobile-links'
                >
                  <MainLinks
                    page='console'
                    pricing={
                      getModuleAccessFromStatus(status, 'pricing').enabled
                    }
                    compact
                  />
                </nav>
              )}
              {open && <SidebarToggle />}
            </div>
          </SidebarContent>
        </Sidebar>
        <SidebarInset
          id='content'
          className='cxc-inset @container/content h-[calc(100svh-var(--app-header-height))] min-h-0 min-w-0 overflow-hidden'
          data-page={current}
          data-area={area}
        >
          <SectionContext.Provider
            value={
              matched && description
                ? { icon: matched.icon, description }
                : null
            }
          >
            {children}
          </SectionContext.Provider>
        </SidebarInset>
      </div>
    </>
  )
}
