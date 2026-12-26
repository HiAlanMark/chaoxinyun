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
import {
  Plus,
  MoreHorizontal,
  List,
  AlertCircle,
  DollarSign,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { canOpenOperation, hasOperation } from '@/lib/admin-permissions'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { useModels } from './models-provider'

export function ModelsPrimaryButtons() {
  const { t } = useTranslation()
  const { setOpen, setCurrentRow } = useModels()
  const canGroup = useAuthStore((s) => hasOperation(s.auth.user, 'groups'))
  const canOpenPricing = useAuthStore((s) =>
    canOpenOperation(s.auth.user, 'pricing')
  )
  // The order is a site setting, which only the root user can save.
  const isRoot = useAuthStore(
    (state) => state.auth.user?.role === ROLE.SUPER_ADMIN
  )

  const handleCreateModel = () => {
    setCurrentRow(null)
    setOpen('create-model')
  }

  const handleMissingModels = () => {
    setOpen('missing-models')
  }

  const handleSync = () => {
    setOpen('sync-wizard')
  }

  const handlePrefillGroups = () => {
    setOpen('prefill-groups')
  }

  return (
    <div className='cxc-admin-actions'>
      {canOpenPricing && (
        <Button
          variant='outline'
          size='sm'
          render={
            <Link to='/operations/$section' params={{ section: 'pricing' }} />
          }
          nativeButton={false}
        >
          <DollarSign data-icon='inline-start' />
          {t('Channel pricing')}
        </Button>
      )}
      <Button onClick={handleSync} variant='outline' size='sm'>
        {t('Sync metadata')}
      </Button>
      {isRoot && (
        <Button
          onClick={() => setOpen('price-sync')}
          variant='outline'
          size='sm'
        >
          {t('Sync pricing')}
        </Button>
      )}
      {isRoot && (
        <Button
          onClick={() => setOpen('model-square-order')}
          variant='outline'
          size='sm'
        >
          {t('Model square order')}
        </Button>
      )}
      {/* Create Model */}
      <Button onClick={handleCreateModel} size='sm'>
        <Plus data-icon='inline-start' />
        {t('Add Model')}
      </Button>

      {/* More Actions */}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant='outline'
              size='icon'
              aria-label={t('More actions')}
            />
          }
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-56'>
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={handleMissingModels}>
              <AlertCircle aria-hidden />
              {t('Missing Models')}
            </DropdownMenuItem>
            {canGroup && (
              <DropdownMenuItem onClick={handlePrefillGroups}>
                <List aria-hidden />
                {t('Prefill Groups')}
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
