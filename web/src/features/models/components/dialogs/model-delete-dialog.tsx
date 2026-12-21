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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { invalidateModelPricing } from '@/features/model-pricing/api'
import { hasPermission } from '@/lib/admin-permissions'
import { ROLE } from '@/lib/roles'
import { createServerError, getServerMessage } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { deleteModel, deleteModels } from '../../api'
import type { Model } from '../../types'
import { invalidateVendorData } from '../../vendor-api'

interface ModelDeleteDialogProps {
  models: Pick<
    Model,
    'id' | 'model_name' | 'name_rule' | 'configured_channel_count'
  >[]
  onClose: () => void
  onSuccess?: () => void
}

export function ModelDeleteDialog(props: ModelDeleteDialogProps) {
  const { t } = useTranslation()
  const checkboxId = useId()
  const pricingCheckboxId = useId()
  const canEditPricing = useAuthStore(
    (s) => s.auth.user?.role === ROLE.SUPER_ADMIN
  )
  const canRoute = useAuthStore((s) =>
    hasPermission(s.auth.user, 'channel', 'write')
  )
  const channelOnly =
    props.models.length > 0 && props.models.every((m) => m.id === 0)
  const mixed = !channelOnly && props.models.some((m) => m.id === 0)
  const hasRoutes = props.models.some(
    (m) => (m.configured_channel_count ?? 0) > 0
  )
  const supportsChannelRemoval = props.models.every(
    (model) => model.name_rule === 0
  )
  const [removePricing, setRemovePricing] = useState(false)
  const [removeFromChannels, setRemoveFromChannels] = useState(false)
  const unlink =
    (channelOnly || removeFromChannels) && canRoute && supportsChannelRemoval
  const blocked =
    !props.models.length ||
    mixed ||
    ((channelOnly || removeFromChannels) && !unlink)
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: async () => {
      if (blocked) throw new Error(t('Failed to delete model'))
      const ids = props.models
        .filter((model) => model.id > 0)
        .map((model) => model.id)
      const names = channelOnly ? props.models.map((m) => m.model_name) : []
      const clearPrice = removePricing && canEditPricing
      const response =
        ids.length === 1
          ? await deleteModel(ids[0], unlink, clearPrice)
          : await deleteModels(ids, unlink, clearPrice, names)
      if (!response.success) {
        throw createServerError(response, t('Failed to delete model'))
      }
      return response.data
    },
    onSuccess: async (result) => {
      await invalidateVendorData(client)
      if (removePricing) await invalidateModelPricing(client)
      if (unlink) {
        await Promise.all(
          [
            ['channels'],
            ['playground-models'],
            ['console', 'available-models'],
            ['console', 'model-info'],
          ].map((queryKey) => client.invalidateQueries({ queryKey }))
        )
      }
      if (channelOnly) {
        toast.success(
          t('Updated {{count}} channels.', { count: result.updated_channels })
        )
      } else {
        toast.success(
          t('Successfully deleted {{count}} model(s)', {
            count: result.deleted_count,
          })
        )
      }
      props.onSuccess?.()
      props.onClose()
    },
  })
  const metadataDescription =
    props.models.length === 1
      ? t('Delete model "{{name}}"?', { name: props.models[0].model_name })
      : t('Delete {{count}} models?', { count: props.models.length })
  let errorMessage = mutation.error?.message
  if (isAxiosError(mutation.error)) {
    errorMessage =
      getServerMessage(mutation.error.response?.data) || errorMessage
  }
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) props.onClose()
      }}
      title={channelOnly ? t('Remove from channels') : t('Delete Models?')}
      desc={
        channelOnly ? (
          <div className='space-y-2'>
            <p>
              {t(
                'These models will stop accepting requests on all channels. Request logs and channel credentials are kept.'
              )}
            </p>
            <ul className='bg-muted text-foreground max-h-32 overflow-y-auto rounded-md px-3 py-2 font-mono text-sm'>
              {props.models.map((m) => (
                <li className='break-all' key={m.model_name}>
                  {m.model_name}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          metadataDescription
        )
      }
      confirmText={channelOnly ? t('Remove from channels') : t('Delete')}
      destructive
      disabled={blocked}
      isLoading={mutation.isPending}
      handleConfirm={() => mutation.mutate()}
    >
      <div className='space-y-3'>
        {!channelOnly && (
          <div className='flex items-start gap-2'>
            <Checkbox
              id={checkboxId}
              className='mt-0.5'
              checked={unlink}
              disabled={
                mutation.isPending || !supportsChannelRemoval || !canRoute
              }
              onCheckedChange={(checked) =>
                setRemoveFromChannels(checked === true)
              }
            />
            <Label htmlFor={checkboxId} className='flex-wrap leading-normal'>
              {t('Also remove from all channels')}
              {!supportsChannelRemoval && (
                <span className='text-muted-foreground text-xs font-normal'>
                  {t('Only available for exact matching')}
                </span>
              )}
            </Label>
          </div>
        )}
        {!canRoute && supportsChannelRemoval && (
          <p className='text-muted-foreground text-sm'>
            {t('Edit channel routing permission required.')}
          </p>
        )}
        {hasRoutes && !unlink && !channelOnly && supportsChannelRemoval && (
          <p className='text-muted-foreground text-sm'>
            {t(
              'Deleting metadata alone keeps these models on their channels. They will still appear in the list.'
            )}
          </p>
        )}
        {unlink && (
          <p className='text-muted-foreground text-sm'>
            {t('Channels with automatic sync will ignore the removed models.')}
          </p>
        )}
        <div className='flex items-start gap-2'>
          <Checkbox
            id={pricingCheckboxId}
            className='mt-0.5'
            checked={removePricing}
            disabled={mutation.isPending || !canEditPricing}
            onCheckedChange={(checked) => setRemovePricing(checked === true)}
          />
          <Label htmlFor={pricingCheckboxId} className='leading-normal'>
            {t('Also remove pricing')}
          </Label>
        </div>
        {(removePricing || !canEditPricing) && (
          <p className='text-muted-foreground text-sm'>
            {canEditPricing
              ? t('Built-in pricing may become effective again.')
              : t('Model pricing is managed by a super administrator.')}
          </p>
        )}
        {mutation.isError && (
          <p role='alert' className='text-destructive text-sm'>
            {errorMessage || t('Failed to delete model')}
          </p>
        )}
      </div>
    </ConfirmDialog>
  )
}
