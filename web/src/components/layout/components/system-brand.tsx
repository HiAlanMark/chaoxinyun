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
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { CxyWordmark } from '@/components/cxy-wordmark'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { CXY_COMPACT_MARK, hasWordmark, siteName } from '@/lib/cxy-brand'
import { cn } from '@/lib/utils'

type SystemBrandProps = {
  defaultName?: string
  defaultVersion?: string
  /**
   * Visual layout:
   * - 'sidebar': stacked card style (used inside the sidebar header).
   * - 'inline': compact horizontal pill (used inside the top app bar).
   */
  variant?: 'sidebar' | 'inline'
}

/**
 * System brand component
 * Displays current system logo + name.
 * - inline: compact pill in the top app bar; clicking navigates to home (/)
 * - sidebar: stacked card in the sidebar header (display only)
 */
export function SystemBrand(props: SystemBrandProps) {
  const { t } = useTranslation()
  const { status } = useStatus()
  const { logo, systemName, loading } = useSystemConfig()

  const variant = props.variant ?? 'sidebar'
  const name =
    status?.system_name ||
    props.defaultName ||
    siteName(systemName || 'New API', logo, loading)
  const wordmark = hasWordmark(name, logo)
  const version =
    status?.version || props.defaultVersion || t('Unknown version')

  if (variant === 'inline') {
    return (
      <Link
        to='/'
        aria-label={t('Go to home')}
        className={cn(
          'text-foreground inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 text-sm font-medium transition-colors outline-none select-none',
          wordmark ? 'h-9' : 'h-7',
          'hover:bg-accent focus-visible:ring-ring/40 focus-visible:ring-2'
        )}
      >
        {wordmark ? (
          <>
            <CxyWordmark className='hidden w-[106px] @min-[146px]/system-brand:block' />
            <img
              src={CXY_COMPACT_MARK}
              alt={name}
              className='w-10 object-contain @min-[146px]/system-brand:hidden dark:brightness-0 dark:invert'
            />
          </>
        ) : (
          <>
            <div className='flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-md'>
              <img
                src={logo}
                alt={t('Logo')}
                className='size-full rounded-md object-contain'
              />
            </div>
            <span className='max-w-[12rem] truncate'>{name}</span>
          </>
        )}
      </Link>
    )
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          size='lg'
          className='hover:text-sidebar-foreground active:text-sidebar-foreground cursor-default hover:bg-transparent active:bg-transparent'
          render={<div />}
        >
          {wordmark ? (
            <>
              <CxyWordmark className='w-[108px] group-data-[collapsible=icon]:hidden' />
              <img
                src={CXY_COMPACT_MARK}
                alt={name}
                className='hidden w-8 object-contain group-data-[collapsible=icon]:block dark:brightness-0 dark:invert'
              />
              <span className='truncate text-xs group-data-[collapsible=icon]:hidden'>
                {version}
              </span>
            </>
          ) : (
            <>
              <div className='flex aspect-square size-8 items-center justify-center overflow-hidden rounded-lg'>
                <img
                  src={logo}
                  alt={t('Logo')}
                  className='size-full rounded-lg object-contain'
                />
              </div>
              <div className='grid flex-1 text-start text-sm leading-tight group-data-[collapsible=icon]:hidden'>
                <span className='truncate font-semibold'>{name}</span>
                <span className='truncate text-xs'>{version}</span>
              </div>
            </>
          )}
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
