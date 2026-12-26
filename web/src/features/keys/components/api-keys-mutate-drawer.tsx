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
import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, KeyRound, Settings2, Clock3 } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useForm, useWatch, type SubmitErrorHandler } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateTimePicker } from '@/components/datetime-picker'
import { MultiSelect } from '@/components/multi-select'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'

import '@/features/cxy-console/key-editor.css'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogClose,
} from '@/components/ui/dialog'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { RelatedPolicyLink } from '@/features/system-settings/request-policies/related-policy-link'
import { useStatus } from '@/hooks/use-status'
import { getUserModels, getUserGroups } from '@/lib/api'
import { getCurrencyLabel } from '@/lib/currency'
import { handleServerError } from '@/lib/handle-server-error'
import {
  requireServerSuccess,
  translateServerText,
} from '@/lib/server-error-message'

import {
  createApiKey,
  updateApiKey,
  getApiKey,
  getTokenAutoGroups,
  getTokenPassages,
} from '../api'
import { ERROR_MESSAGES, SUCCESS_MESSAGES } from '../constants'
import {
  getApiKeyFormSchema,
  type ApiKeyFormValues,
  getApiKeyFormDefaultValues,
  transformFormDataToPayload,
  transformApiKeyToFormDefaults,
} from '../lib'
import type { ApiKey } from '../types'
import {
  ApiKeyGroupCombobox,
  type ApiKeyGroupOption,
} from './api-key-group-combobox'
import { useApiKeys } from './api-keys-provider'
import { AutoGroupOrderEditor } from './auto-group-order-editor'

type ApiKeyMutateDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRow?: ApiKey
}

function buildBatchKeyName(baseName: string | undefined, index: number): string {
  if (index === 0 && baseName) return baseName
  const suffix = Math.random().toString(36).slice(2, 8)
  return `${baseName || 'default'}-${suffix}`
}

function computeExpiryEndDate(duration: string): Date {
  const end = new Date()
  if (duration === 'hour') end.setHours(end.getHours() + 1)
  if (duration === 'day' || duration === 'custom') {
    end.setDate(end.getDate() + 1)
  }
  if (duration === 'month') {
    const day = end.getDate()
    end.setDate(1)
    end.setMonth(end.getMonth() + 1)
    end.setDate(
      Math.min(
        day,
        new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()
      )
    )
  }
  return end
}

export function ApiKeysMutateDrawer({
  open,
  onOpenChange,
  currentRow,
}: ApiKeyMutateDrawerProps) {
  const { t } = useTranslation()
  const expirationLabel = useId()
  const restrictionsDescription = useId()
  const isUpdate = !!currentRow
  const currentRowId = currentRow?.id
  const { triggerRefresh, initialChannelId, setInitialChannelId } = useApiKeys()
  const { status, loading: statusLoading } = useStatus()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedExpiry, setSelectedExpiry] = useState<{
    target: string
    value: string
  } | null>(null)
  const [advancedState, setAdvancedState] = useState<{
    target: string
    open: boolean
  }>({ target: '', open: false })
  const initializedTargetRef = useRef<string | null>(null)
  const defaultUseAutoGroup = status?.default_use_auto_group === true

  // Fetch models
  const { data: modelsData } = useQuery({
    queryKey: ['user-models'],
    queryFn: async () => requireServerSuccess(await getUserModels()),
    enabled: open,
    staleTime: 0,
  })

  // Fetch groups
  const {
    data: groupsData,
    isFetched: groupsFetched,
    isFetching: groupsFetching,
  } = useQuery({
    queryKey: ['user-groups'],
    queryFn: async () => requireServerSuccess(await getUserGroups()),
    enabled: open,
    staleTime: 0,
  })

  const {
    data: apiKeyData,
    isFetched: apiKeyFetched,
    isFetching: apiKeyFetching,
  } = useQuery({
    queryKey: ['api-key', currentRowId],
    queryFn: async () =>
      requireServerSuccess(await getApiKey(currentRowId ?? 0)),
    enabled: open && isUpdate && currentRowId !== undefined,
    staleTime: 0,
  })

  const {
    data: autoGroupsData,
    isFetched: autoGroupsFetched,
    isFetching: autoGroupsFetching,
  } = useQuery({
    queryKey: ['token-auto-groups'],
    queryFn: async () => requireServerSuccess(await getTokenAutoGroups()),
    enabled: open,
    staleTime: 0,
  })

  const { data: passagesData } = useQuery({
    queryKey: ['token-passages'],
    queryFn: async () => requireServerSuccess(await getTokenPassages()),
    enabled: open,
    staleTime: 30_000,
  })
  const passages = passagesData?.data?.passages ?? []

  const models = modelsData?.data || []
  const groups = useMemo<ApiKeyGroupOption[]>(
    () =>
      Object.entries(groupsData?.data || {}).map(([key, info]) => ({
        value: key,
        label: key,
        desc: info.desc ? translateServerText(t, info.desc) : key,
        ratio: info.ratio,
      })),
    [groupsData, t]
  )
  const backendHasAuto = groups.some((g) => g.value === 'auto')
  const availableAutoGroupNames = useMemo(
    () => groups.filter((group) => group.value !== 'auto').map((g) => g.value),
    [groups]
  )
  const globalAutoGroups = useMemo(() => {
    const available = new Set(availableAutoGroupNames)
    return (autoGroupsData?.data?.groups || []).filter((group) =>
      available.has(group)
    )
  }, [autoGroupsData, availableAutoGroupNames])
  const globalAutoGroupOptions = useMemo(() => {
    const groupsByValue = new Map(groups.map((group) => [group.value, group]))
    return globalAutoGroups.flatMap((group) => {
      const option = groupsByValue.get(group)
      return option ? [option] : []
    })
  }, [globalAutoGroups, groups])
  const maxAutoGroups =
    Number.isInteger(autoGroupsData?.data?.max_count) &&
    Number(autoGroupsData?.data?.max_count) > 0
      ? Number(autoGroupsData?.data?.max_count)
      : 5
  const schema = useMemo(
    () => getApiKeyFormSchema(t, maxAutoGroups),
    [t, maxAutoGroups]
  )

  const form = useForm<ApiKeyFormValues>({
    resolver: zodResolver(schema),
    defaultValues: getApiKeyFormDefaultValues(
      defaultUseAutoGroup,
      initialChannelId
    ),
  })

  const formTarget =
    isUpdate && currentRow ? `update:${currentRow.id}` : 'create'
  const activeSessionKey = open ? formTarget : ''
  const advancedOpen =
    open &&
    advancedState.target === activeSessionKey &&
    advancedState.open
  const setAdvancedOpen = (nextOpen: boolean) => {
    setAdvancedState({ target: activeSessionKey, open: nextOpen })
  }
  const setExpiry = (value: string) => {
    setSelectedExpiry({ target: activeSessionKey, value })
  }
  const queriesReadyForInit =
    open &&
    groupsFetched &&
    !groupsFetching &&
    autoGroupsFetched &&
    !autoGroupsFetching &&
    (isUpdate
      ? apiKeyFetched &&
        !apiKeyFetching &&
        Boolean(apiKeyData?.success && apiKeyData.data)
      : !statusLoading)

  // Load existing data when updating
  useEffect(() => {
    if (!open) {
      initializedTargetRef.current = null
      setInitialChannelId(0)
      form.reset(
        getApiKeyFormDefaultValues(defaultUseAutoGroup && backendHasAuto, 0)
      )
      return
    }
    if (!queriesReadyForInit) return

    if (initializedTargetRef.current === formTarget) return
    if (isUpdate && currentRow) {
      if (apiKeyData?.success && apiKeyData.data) {
        form.reset(
          transformApiKeyToFormDefaults(
            apiKeyData.data,
            availableAutoGroupNames,
            maxAutoGroups
          )
        )
        initializedTargetRef.current = formTarget
      }
    } else {
      form.reset(
        getApiKeyFormDefaultValues(
          defaultUseAutoGroup && backendHasAuto,
          initialChannelId
        )
      )
      initializedTargetRef.current = formTarget
    }
  }, [
    open,
    queriesReadyForInit,
    formTarget,
    isUpdate,
    currentRow,
    form,
    defaultUseAutoGroup,
    backendHasAuto,
    apiKeyData,
    availableAutoGroupNames,
    maxAutoGroups,
    initialChannelId,
    setInitialChannelId,
  ])

  const isFormInitialized = queriesReadyForInit
  const selectedGroup = useWatch({ control: form.control, name: 'group' })
  const watchedExpiredTime = useWatch({
    control: form.control,
    name: 'expired_time',
  })
  let expiry = watchedExpiredTime ? 'custom' : 'never'
  if (selectedExpiry?.target === activeSessionKey) {
    expiry = selectedExpiry.value
  }

  // Correct group after groups load: if the form value is not in available groups, fall back
  useEffect(() => {
    if (groups.length === 0) return
    const currentGroup = selectedGroup
    if (currentGroup && !groups.some((g) => g.value === currentGroup)) {
      const fallback =
        groups.find((g) => g.value === 'default')?.value ??
        groups[0]?.value ??
        ''
      form.setValue('group', fallback)
      if (currentGroup === 'auto') {
        form.setValue('auto_groups', [])
        form.setValue('auto_groups_mode', 'inherit')
        form.setValue('cross_group_retry', false)
      }
    }
  }, [groups, form, selectedGroup])

  const onSubmit = async (data: ApiKeyFormValues) => {
    setIsSubmitting(true)
    try {
      const basePayload = transformFormDataToPayload(data)

      if (isUpdate && currentRow) {
        const result = await updateApiKey({
          ...basePayload,
          id: currentRow.id,
        })
        if (result.success) {
          toast.success(t(SUCCESS_MESSAGES.API_KEY_UPDATED))
          onOpenChange(false)
          triggerRefresh()
        } else {
          handleServerError(result, t(ERROR_MESSAGES.UPDATE_FAILED))
        }
      } else {
        // Create mode - handle batch creation
        const count = data.tokenCount || 1
        let successCount = 0

        for (let i = 0; i < count; i++) {
          const result = await createApiKey({
            ...basePayload,
            name: buildBatchKeyName(data.name, i),
          })
          if (result.success) {
            successCount++
          } else {
            handleServerError(result, t(ERROR_MESSAGES.CREATE_FAILED))
            break
          }
        }

        if (successCount > 0) {
          toast.success(
            t('Successfully created {{count}} API Key(s)', {
              count: successCount,
            })
          )
          onOpenChange(false)
          triggerRefresh()
        }
      }
    } catch (error) {
      handleServerError(error, t(ERROR_MESSAGES.UNEXPECTED))
    } finally {
      setIsSubmitting(false)
    }
  }

  const onInvalid: SubmitErrorHandler<ApiKeyFormValues> = (errors) => {
    if (
      errors.group ||
      errors.auto_groups ||
      errors.tokenCount ||
      errors.model_limits ||
      errors.allow_ips
    ) {
      setAdvancedOpen(true)
    }
    toast.error(t('Please fix the highlighted fields before saving'))
  }

  const autoGroupsMode = useWatch({
    control: form.control,
    name: 'auto_groups_mode',
  })
  const unlimitedQuota = useWatch({
    control: form.control,
    name: 'unlimited_quota',
  })
  const selectedChannelId =
    useWatch({ control: form.control, name: 'channel_id' }) ?? 0
  const selectedPassage = passages.find(
    (p) => p.channel_id === selectedChannelId
  )
  const count = useWatch({ control: form.control, name: 'tokenCount' }) ?? 1
  let submitLabel =
    count > 1 ? t('Create {{count}} keys', { count }) : t('Create key')
  if (isUpdate) submitLabel = t('Save changes')
  if (isSubmitting) submitLabel = t('Saving...')
  const options = [
    { value: 'never', label: t('Never') },
    { value: 'hour', label: t('1 Hour') },
    { value: 'day', label: t('1 Day') },
    { value: 'month', label: t('1 Month') },
    { value: 'custom', label: t('Custom') },
  ]
  const setDuration = (value: string) => {
    const end = computeExpiryEndDate(value)
    setExpiry(value)
    if (value !== 'custom' || !form.getValues('expired_time')) {
      form.setValue('expired_time', value === 'never' ? null : end, {
        shouldDirty: true,
        shouldValidate: true,
      })
    }
  }
  const title = isUpdate ? t('Update API Key') : t('Create API Key')
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!isSubmitting) onOpenChange(value)
      }}
    >
      <DialogContent
        className='cxc-pop cxc-key-editor'
        showCloseButton={!isSubmitting}
      >
        <DialogHeader>
          <span className='cxc-key-symbol'>
            <KeyRound aria-hidden='true' size={20} />
          </span>
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              {isUpdate
                ? t('Changes apply to the next request with this key.')
                : t('Use a separate API key for each project or environment.')}
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form {...form}>
          <form
            id='api-key-form'
            onSubmit={form.handleSubmit(onSubmit, onInvalid)}
            aria-busy={!isFormInitialized}
            inert={!isFormInitialized || isSubmitting ? true : undefined}
            className='cxc-key-fields'
          >
            <FormField
              control={form.control}
              name='name'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Name')}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      autoComplete='off'
                      placeholder={t(
                        'For example, customer support or staging'
                      )}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='channel_id'
              render={({ field }) => {
                const currentVal = Number(field.value ?? 0)
                const missingCurrent =
                  currentVal > 0 &&
                  !passages.some((p) => p.channel_id === currentVal)
                return (
                  <FormItem>
                    <FormLabel>{t('Bound passage')}</FormLabel>
                    <FormControl>
                      <NativeSelect
                        className='w-full'
                        value={String(currentVal)}
                        onChange={(e) =>
                          field.onChange(Number(e.target.value) || 0)
                        }
                      >
                        <NativeSelectOption value='0'>
                          {t(
                            'Automatic passage matching (route by request specs)'
                          )}
                        </NativeSelectOption>
                        {missingCurrent && (
                          <NativeSelectOption value={String(currentVal)}>
                            {`${t('Passage')} #${currentVal}`}
                          </NativeSelectOption>
                        )}
                        {passages.map((p) => {
                          const optionLabel = p.label
                            ? `${p.label} (#${p.channel_id})`
                            : `${t('Passage')} #${p.channel_id}`
                          return (
                            <NativeSelectOption
                              key={p.channel_id}
                              value={String(p.channel_id)}
                            >
                              {optionLabel}
                            </NativeSelectOption>
                          )
                        })}
                      </NativeSelect>
                    </FormControl>
                    {selectedPassage ? (
                      <div className='bg-muted/35 space-y-2 rounded-lg border p-3 text-xs'>
                        <div className='flex flex-wrap items-center justify-between gap-2'>
                          <strong className='text-foreground'>
                            {selectedPassage.label || t('Passage')} #
                            {selectedPassage.channel_id}
                          </strong>
                          <span className='text-muted-foreground'>
                            {t(
                              'Standard model IDs work directly without custom headers.'
                            )}
                          </span>
                        </div>
                        {selectedPassage.models.length > 0 && (
                          <div className='flex flex-wrap gap-1.5'>
                            {selectedPassage.models.map((m) => {
                              const resText =
                                m.capability?.resolutions?.join('/') || ''
                              return (
                                <span
                                  key={m.model_name}
                                  className='bg-background inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px]'
                                >
                                  <span>{m.model_name}</span>
                                  {resText && (
                                    <small className='text-muted-foreground'>
                                      · {resText}
                                    </small>
                                  )}
                                </span>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <FormDescription>
                        {t(
                          'Automatically selects a compatible passage based on the requested model, resolution and format.'
                        )}
                      </FormDescription>
                    )}
                    <FormMessage />
                  </FormItem>
                )
              }}
            />
            <FormField
              control={form.control}
              name='expired_time'
              render={({ field }) => (
                <FormItem>
                  <span className='cxc-key-period-label' id={expirationLabel}>
                    {t('Expiration Time')}
                  </span>
                  <div
                    className='cxc-key-period'
                    role='group'
                    aria-labelledby={expirationLabel}
                  >
                    {options.map((option) => (
                      <Button
                        variant='ghost'
                        type='button'
                        key={option.value}
                        aria-pressed={expiry === option.value}
                        onClick={() => setDuration(option.value)}
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                  {expiry !== 'never' && (
                    <FormControl>
                      <DateTimePicker
                        value={field.value ?? undefined}
                        onChange={(date) => {
                          setExpiry(date ? 'custom' : 'never')
                          field.onChange(date ?? null)
                        }}
                        placeholder={t('Never expires')}
                        className='min-w-0 [&_input[type=time]]:w-24 sm:[&_input[type=time]]:w-32'
                      />
                    </FormControl>
                  )}
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className='cxc-key-budget'>
              <FormField
                control={form.control}
                name='unlimited_quota'
                render={({ field }) => (
                  <FormItem className='cxc-key-switch'>
                    <div>
                      <FormLabel>{t('Set a spending limit')}</FormLabel>
                      <FormDescription>
                        {unlimitedQuota
                          ? t('This key shares your account balance.')
                          : t(
                              'The key stops working when its remaining budget runs out.'
                            )}
                      </FormDescription>
                    </div>
                    <FormControl>
                      <Switch
                        checked={!field.value}
                        onCheckedChange={(checked) => field.onChange(!checked)}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              {!unlimitedQuota && (
                <FormField
                  control={form.control}
                  name='remain_quota_dollars'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {t('Remaining budget ({{currency}})', {
                          currency: getCurrencyLabel(),
                        })}
                      </FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          value={field.value ?? ''}
                          placeholder='0.00'
                          type='number'
                          inputMode='decimal'
                          step='any'
                          min={0}
                          onChange={(e) =>
                            field.onChange(
                              e.target.value === ''
                                ? undefined
                                : e.target.valueAsNumber
                            )
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>
            <Collapsible
              open={advancedOpen}
              onOpenChange={setAdvancedOpen}
              className='cxc-key-more'
            >
              <CollapsibleTrigger
                className='cxc-key-expand'
                aria-label={t('Advanced Settings')}
                aria-describedby={restrictionsDescription}
              >
                <Settings2 aria-hidden='true' size={17} />
                <strong>{t('Advanced Settings')}</strong>
                <small id={restrictionsDescription}>
                  {t('Group, model and IP restrictions')}
                </small>
                <ChevronDown aria-hidden='true' size={16} />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className='cxc-key-rules'>
                  <FormField
                    control={form.control}
                    name='group'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>{t('Group')}</FormLabel>
                        <FormControl>
                          <ApiKeyGroupCombobox
                            options={[
                              {
                                value: '',
                                label: t('Follow account group'),
                                desc: t(
                                  'Use the billing group on your account'
                                ),
                              },
                              ...groups,
                            ]}
                            value={field.value}
                            onValueChange={(group) => {
                              field.onChange(group)
                              if (group === 'auto') {
                                form.setValue('cross_group_retry', true, {
                                  shouldDirty: true,
                                })
                                return
                              }
                              form.setValue('cross_group_retry', false, {
                                shouldDirty: true,
                              })
                            }}
                            placeholder={t('Follow account group')}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {selectedGroup === 'auto' && (
                    <FormField
                      control={form.control}
                      name='auto_groups'
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('Auto group order')}</FormLabel>
                          <FormDescription>
                            {t(
                              'Choose and order the groups this API key will try.'
                            )}
                          </FormDescription>
                          <FormControl>
                            <AutoGroupOrderEditor
                              value={field.value}
                              mode={autoGroupsMode}
                              options={groups}
                              globalOptions={globalAutoGroupOptions}
                              maxCount={maxAutoGroups}
                              onChange={(value) => {
                                form.setValue('auto_groups_mode', value.mode, {
                                  shouldDirty: true,
                                  shouldValidate: false,
                                })
                                form.setValue(
                                  'auto_groups',
                                  value.groups.slice(0, maxAutoGroups),
                                  {
                                    shouldDirty: true,
                                    shouldValidate: true,
                                  }
                                )
                              }}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}

                  {selectedGroup === 'auto' && (
                    <FormField
                      control={form.control}
                      name='cross_group_retry'
                      render={({ field }) => (
                        <FormItem className='cxc-key-switch'>
                          <div className='flex flex-col gap-0.5'>
                            <FormLabel className='text-sm'>
                              {t('Cross-group retry')}
                            </FormLabel>
                            <FormDescription className='line-clamp-2 text-xs sm:line-clamp-none'>
                              {t(
                                'When enabled, if channels in the current group fail, it will try channels in the next group in order.'
                              )}
                              <RelatedPolicyLink section='routing' />
                            </FormDescription>
                          </div>
                          <FormControl>
                            <Switch
                              checked={!!field.value}
                              onCheckedChange={field.onChange}
                            />
                          </FormControl>
                        </FormItem>
                      )}
                    />
                  )}

                  <FormField
                    control={form.control}
                    name='model_limits'
                    render={({ field }) => {
                      const passageModelNames =
                        selectedPassage?.models.map((item) => item.model_name) ??
                        []
                      const candidateModels =
                        passageModelNames.length > 0
                          ? [
                              ...new Set([
                                ...passageModelNames,
                                ...(field.value ?? []),
                              ]),
                            ]
                          : models
                      return (
                        <FormItem>
                          <FormLabel>{t('Model Limits')}</FormLabel>
                          <FormControl>
                            <MultiSelect
                              options={candidateModels.map((m) => ({
                                label: m,
                                value: m,
                              }))}
                              selected={field.value}
                              onChange={field.onChange}
                              placeholder={t(
                                'Select models (empty for allow all)'
                              )}
                            />
                          </FormControl>
                          <FormDescription>
                            {selectedPassage
                              ? t(
                                  'Options are scoped to models supported by the bound passage'
                                )
                              : t(
                                  'Limit which models can be used with this key'
                                )}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )
                    }}
                  />

                  <FormField
                    control={form.control}
                    name='allow_ips'
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>
                          {t('IP Whitelist (supports CIDR)')}
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            {...field}
                            className='min-h-20 resize-y'
                            placeholder={t(
                              'One IP per line (empty for no restriction)'
                            )}
                            rows={3}
                          />
                        </FormControl>
                        <FormDescription>
                          {t(
                            'Do not over-trust this feature. IP may be spoofed. Please use with nginx, CDN and other gateways.'
                          )}
                        </FormDescription>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name='allow_user_quota_query'
                    render={({ field }) => (
                      <FormItem className='cxc-key-switch'>
                        <div className='flex flex-col gap-0.5'>
                          <FormLabel className='text-sm'>
                            {t('Allow querying user quota')}
                          </FormLabel>
                          <FormDescription className='text-xs'>
                            {t(
                              "When enabled, this API key can be used to check your account's remaining and used quota."
                            )}
                          </FormDescription>
                        </div>
                        <FormControl>
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  {!isUpdate && (
                    <FormField
                      control={form.control}
                      name='tokenCount'
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>{t('Quantity')}</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type='number'
                              min='1'
                              step='1'
                              placeholder={t('Number of keys to create')}
                              onChange={(e) =>
                                field.onChange(e.target.valueAsNumber || 1)
                              }
                            />
                          </FormControl>
                          <FormDescription>
                            {t(
                              'Create multiple API keys at once (random suffix will be added to names)'
                            )}
                          </FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          </form>
        </Form>
        <DialogFooter>
          {expiry === 'never' && (
            <span className='cxc-key-life'>
              <Clock3 aria-hidden='true' size={14} />
              {t('Never expires')}
            </span>
          )}
          <DialogClose
            disabled={isSubmitting}
            render={<Button type='button' variant='outline' />}
          >
            {t('Cancel')}
          </DialogClose>
          <Button
            type='submit'
            form='api-key-form'
            disabled={!isFormInitialized || isSubmitting}
          >
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
