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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { BadgeCell } from '@/components/data-table'
import { GroupBadge } from '@/components/group-badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { hasOperation } from '@/lib/admin-permissions'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getGroups, updateUser } from '../api'
import { ERROR_MESSAGES, isUserDeleted } from '../constants'
import type { User } from '../types'
import { useUsers } from './users-provider'

export function InlineUserGroupCell({ user }: { user: User }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { triggerRefresh } = useUsers()
  const operator = useAuthStore((s) => s.auth.user)
  const [menuOpen, setMenuOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  const currentGroup = user.group?.trim() || 'default'
  const canSwitchInline = Boolean(
    operator &&
      hasOperation(operator, 'members') &&
      operator.role > user.role &&
      !isUserDeleted(user)
  )

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    enabled: menuOpen,
    staleTime: 5 * 60 * 1000,
  })

  const queriedGroups = groupsQuery.data?.data
  const options = useMemo(() => {
    const cached =
      queriedGroups ??
      queryClient.getQueryData<{ data?: string[] }>(['groups'])?.data ??
      []
    const merged = new Set<string>(['default', currentGroup, ...cached])
    return [...merged].filter(Boolean).sort((a, b) => {
      if (a === 'default') return -1
      if (b === 'default') return 1
      return a.localeCompare(b)
    })
  }, [currentGroup, queriedGroups, queryClient])

  if (!canSwitchInline) {
    return (
      <BadgeCell>
        <GroupBadge group={currentGroup} className='font-normal' />
      </BadgeCell>
    )
  }

  const handleSelectGroup = async (nextGroup: string) => {
    if (nextGroup === currentGroup || saving) return
    setSaving(true)
    try {
      const result = await updateUser({
        id: user.id,
        username: user.username,
        display_name: user.display_name || '',
        remark: user.remark || '',
        group: nextGroup,
      })
      if (result.success) {
        toast.success(
          t('Switched {{username}} to group "{{group}}"', {
            username: user.username,
            group: nextGroup,
          })
        )
        triggerRefresh()
      } else {
        handleServerError(result, t(ERROR_MESSAGES.UNEXPECTED))
      }
    } catch (error) {
      handleServerError(error, t(ERROR_MESSAGES.UNEXPECTED))
    } finally {
      setSaving(false)
    }
  }

  return (
    <BadgeCell>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          disabled={saving}
          aria-label={t('Switch group for {{username}}', {
            username: user.username,
          })}
          className='hover:bg-muted/70 focus-visible:ring-ring inline-flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 transition-colors outline-none focus-visible:ring-2 disabled:opacity-50'
        >
          <GroupBadge
            group={currentGroup}
            copyable={false}
            className='pointer-events-none font-normal'
          />
          <ChevronDown className='text-muted-foreground size-3 shrink-0' />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align='start'
          className='max-h-64 w-48 overflow-y-auto'
        >
          {options.map((g) => (
            <DropdownMenuItem
              key={g}
              onClick={() => void handleSelectGroup(g)}
              className='flex items-center justify-between gap-2 text-xs'
            >
              <span className='truncate font-medium'>{g}</span>
              {g === currentGroup && (
                <Check className='text-primary size-3.5 shrink-0' />
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </BadgeCell>
  )
}
