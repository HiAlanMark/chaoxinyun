import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import {
  addChannelPricingModels,
  fetchChannelPricingUpstreamModels,
  type ChannelPricingChannel,
  type ChannelPricingFetchedModels,
  type ChannelPricingSystemModel,
} from '../api'

export type ChannelAddModelsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  channel: ChannelPricingChannel
  publicPassageName: string
  systemModels: ChannelPricingSystemModel[]
  vendorMap: Map<number, string>
}

export function ChannelAddModelsDialog(props: ChannelAddModelsDialogProps) {
  if (!props.open) return null
  return <ChannelAddModelsDialogBody {...props} />
}

function ChannelAddModelsDialogBody(props: ChannelAddModelsDialogProps) {
  const { t } = useTranslation()
  const client = useQueryClient()

  const memberChannels = useMemo(() => {
    if (
      props.channel.member_channels &&
      props.channel.member_channels.length > 0
    ) {
      return props.channel.member_channels
    }
    return [
      {
        id: props.channel.id,
        name: props.channel.name,
        status: props.channel.status,
      },
    ]
  }, [props.channel])

  const [activeTab, setActiveTab] = useState<'auto' | 'manual'>('auto')
  const [targetChannelId, setTargetChannelId] = useState<number>(
    props.channel.id
  )
  const [fetchedResult, setFetchedResult] =
    useState<ChannelPricingFetchedModels | null>(null)
  const [autoSelected, setAutoSelected] = useState<string[]>([])
  const [autoAddedSummary, setAutoAddedSummary] = useState<string[]>([])
  const [fetchErrorText, setFetchErrorText] = useState('')

  const [manualSearch, setManualSearch] = useState('')
  const [manualSelected, setManualSelected] = useState<string[]>([])

  const mountedSet = useMemo(() => {
    const set = new Set<string>()
    for (const m of props.channel.models ?? []) {
      set.add(m.model_name)
    }
    for (const [src, dst] of Object.entries(
      props.channel.model_mapping ?? {}
    )) {
      if (src) set.add(src)
      if (dst) set.add(dst)
    }
    for (const m of autoAddedSummary) {
      set.add(m)
    }
    return set
  }, [props.channel.models, props.channel.model_mapping, autoAddedSummary])

  const refreshPricingQueries = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['channel-pricing'] }),
      client.invalidateQueries({ queryKey: ['pricing'] }),
    ])
  }

  const notifyUnregisteredToast = (unregistered: string[]) => {
    if (!unregistered.length) return
    const preview = unregistered.slice(0, 5).join(', ')
    const suffix =
      unregistered.length > 5 ? ` (+${unregistered.length - 5})` : ''
    toast.warning(
      t(
        'Skipped {{count}} model IDs not registered in the system: {{models}}',
        {
          count: unregistered.length,
          models: `${preview}${suffix}`,
        }
      )
    )
  }

  const fetchPreviewMutation = useMutation({
    mutationFn: async () => {
      setFetchErrorText('')
      setAutoAddedSummary([])
      return fetchChannelPricingUpstreamModels(targetChannelId)
    },
    onSuccess: (res) => {
      setFetchedResult(res)
      setAutoSelected(res.addable_models)
      if (res.unregistered_models.length > 0) {
        notifyUnregisteredToast(res.unregistered_models)
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t('Failed to fetch models')
      setFetchErrorText(msg)
      handleServerError(err)
    },
  })

  const oneClickAutoAddMutation = useMutation({
    mutationFn: async () => {
      setFetchErrorText('')
      setAutoAddedSummary([])
      const fetched = await fetchChannelPricingUpstreamModels(targetChannelId)
      if (fetched.addable_models.length === 0) {
        return { fetched, added: [] as string[] }
      }
      const addRes = await addChannelPricingModels(
        targetChannelId,
        fetched.addable_models
      )
      return { fetched, added: addRes.added_models }
    },
    onSuccess: async ({ fetched, added }) => {
      setFetchedResult({
        ...fetched,
        addable_models: fetched.addable_models.filter(
          (m) => !added.includes(m)
        ),
        already_mounted_models: [
          ...new Set([...fetched.already_mounted_models, ...added]),
        ].sort(),
      })
      setAutoSelected([])
      setAutoAddedSummary(added)
      if (added.length > 0) {
        await refreshPricingQueries()
        toast.success(
          t('Added {{count}} registered models to this passage', {
            count: added.length,
          })
        )
      } else if (fetched.unregistered_models.length === 0) {
        toast.info(
          t('All registered models from upstream are already in this passage')
        )
      }
      if (fetched.unregistered_models.length > 0) {
        notifyUnregisteredToast(fetched.unregistered_models)
      } else if (added.length > 0) {
        props.onOpenChange(false)
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : t('Failed to fetch models')
      setFetchErrorText(msg)
      handleServerError(err)
    },
  })

  const confirmAddMutation = useMutation({
    mutationFn: async (modelsToAdd: string[]) =>
      addChannelPricingModels(targetChannelId, modelsToAdd),
    onSuccess: async (res) => {
      await refreshPricingQueries()
      if (res.added_models.length > 0) {
        toast.success(
          t('Added {{count}} registered models to this passage', {
            count: res.added_models.length,
          })
        )
      }
      if (res.unregistered_models.length > 0) {
        notifyUnregisteredToast(res.unregistered_models)
      }
      props.onOpenChange(false)
    },
    onError: (err) => handleServerError(err),
  })

  const filteredSystemModels = useMemo(() => {
    const kw = manualSearch.trim().toLowerCase()
    if (!kw) return props.systemModels
    return props.systemModels.filter((item) => {
      const vName = item.vendor_id
        ? (props.vendorMap.get(item.vendor_id) ?? '')
        : ''
      return (
        item.model_name.toLowerCase().includes(kw) ||
        vName.toLowerCase().includes(kw) ||
        (item.tags ?? '').toLowerCase().includes(kw)
      )
    })
  }, [props.systemModels, props.vendorMap, manualSearch])

  const selectableManualModels = useMemo(
    () =>
      filteredSystemModels
        .map((m) => m.model_name)
        .filter((name) => !mountedSet.has(name)),
    [filteredSystemModels, mountedSet]
  )

  const toggleAutoModel = (name: string, checked: boolean) => {
    setAutoSelected((prev) => {
      if (checked) return [...new Set([...prev, name])]
      return prev.filter((item) => item !== name)
    })
  }

  const toggleManualModel = (name: string, checked: boolean) => {
    if (mountedSet.has(name)) return
    setManualSelected((prev) => {
      if (checked) return [...new Set([...prev, name])]
      return prev.filter((item) => item !== name)
    })
  }

  const isBusy =
    fetchPreviewMutation.isPending ||
    oneClickAutoAddMutation.isPending ||
    confirmAddMutation.isPending

  const activeAddSelection =
    activeTab === 'auto' ? autoSelected : manualSelected

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={`${t('Add model')} · #${props.channel.id} ${props.publicPassageName}`}
      description={t(
        'Both auto-fetch and manual add strictly allow only models already registered in the system.'
      )}
      contentClassName='max-h-[90vh] sm:max-w-2xl'
      footer={
        <div className='flex w-full items-center justify-end gap-2'>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={isBusy}
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='button'
            size='sm'
            disabled={!activeAddSelection.length || isBusy}
            onClick={() => confirmAddMutation.mutate(activeAddSelection)}
          >
            <Plus className='size-3.5' />
            <span>
              {t('Add selected models ({{count}})', {
                count: activeAddSelection.length,
              })}
            </span>
          </Button>
        </div>
      }
    >
      <div className='flex min-w-0 flex-col gap-3 text-[13px]'>
        {memberChannels.length > 1 && (
          <div className='bg-muted/35 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs'>
            <span className='text-foreground font-medium'>
              {t('Target upstream channel')}:
            </span>
            <NativeSelect
              size='sm'
              aria-label={t('Target upstream channel')}
              className='w-56 text-xs'
              value={targetChannelId}
              onChange={(e) => {
                setTargetChannelId(Number(e.target.value))
                setFetchedResult(null)
                setAutoSelected([])
                setAutoAddedSummary([])
                setFetchErrorText('')
              }}
            >
              {memberChannels.map((mem) => (
                <NativeSelectOption key={mem.id} value={mem.id}>
                  #{mem.id} {mem.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}

        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as 'auto' | 'manual')}
          className='flex min-w-0 flex-col gap-3'
        >
          <TabsList className='grid w-full grid-cols-2'>
            <TabsTrigger value='auto'>{t('Auto-fetch models')}</TabsTrigger>
            <TabsTrigger value='manual'>{t('Manually add models')}</TabsTrigger>
          </TabsList>

          {/* Tab 1: Auto-fetch models */}
          <TabsContent value='auto' className='flex flex-col gap-3'>
            <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3'>
              <p className='text-muted-foreground min-w-0 flex-1 text-xs leading-5'>
                {t(
                  'Queries the upstream /models endpoint automatically. Unregistered upstream model IDs will never be added and will be listed below.'
                )}
              </p>
              <div className='flex shrink-0 flex-wrap items-center gap-2'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='h-8 gap-1.5 px-2.5 text-xs'
                  disabled={isBusy}
                  onClick={() => fetchPreviewMutation.mutate()}
                >
                  <RefreshCw
                    className={cn(
                      'size-3.5',
                      fetchPreviewMutation.isPending && 'animate-spin'
                    )}
                  />
                  <span>{t('Fetch model list')}</span>
                </Button>
                <Button
                  type='button'
                  size='sm'
                  className='h-8 gap-1.5 px-3 text-xs'
                  disabled={isBusy}
                  onClick={() => oneClickAutoAddMutation.mutate()}
                >
                  <Download className='size-3.5' />
                  <span>{t('Auto-fetch & add')}</span>
                </Button>
              </div>
            </div>

            {fetchErrorText && (
              <div
                role='alert'
                className='bg-destructive/10 text-destructive rounded-lg border px-3 py-2 text-xs'
              >
                {fetchErrorText}
              </div>
            )}

            {autoAddedSummary.length > 0 && (
              <div className='flex items-start gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-900 dark:text-emerald-200'>
                <CheckCircle2 className='mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400' />
                <div className='min-w-0 flex-1 space-y-1'>
                  <div className='font-semibold'>
                    {t('Added {{count}} registered models to this passage', {
                      count: autoAddedSummary.length,
                    })}
                  </div>
                  <div className='flex flex-wrap gap-1'>
                    {autoAddedSummary.map((name) => (
                      <Badge
                        key={name}
                        variant='secondary'
                        className='font-mono text-[11px]'
                      >
                        {name}
                      </Badge>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {fetchedResult && fetchedResult.unregistered_models.length > 0 && (
              <div
                role='alert'
                data-testid='unregistered-models-alert'
                className='flex items-start gap-2 rounded-lg border border-amber-500/45 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200'
              >
                <AlertTriangle className='mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400' />
                <div className='min-w-0 flex-1 space-y-1.5'>
                  <div className='font-semibold'>
                    {t(
                      'Found {{count}} model IDs not registered in the system (not added):',
                      { count: fetchedResult.unregistered_models.length }
                    )}
                  </div>
                  <div className='max-h-32 overflow-y-auto'>
                    <div className='flex flex-wrap gap-1'>
                      {fetchedResult.unregistered_models.map((rawId) => (
                        <span
                          key={rawId}
                          className='rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px]'
                        >
                          {rawId}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className='text-[11px] opacity-90'>
                    {t(
                      'To mount any of these models, register their model IDs in Model Metadata first.'
                    )}
                  </p>
                </div>
              </div>
            )}

            {fetchedResult && (
              <div className='bg-card overflow-hidden rounded-xl border'>
                <div className='bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs'>
                  <span className='text-foreground font-semibold'>
                    {t(
                      'Addable registered models ({{selected}} / {{total}})',
                      {
                        selected: autoSelected.length,
                        total: fetchedResult.addable_models.length,
                      }
                    )}
                  </span>
                  {fetchedResult.addable_models.length > 0 && (
                    <div className='flex items-center gap-2'>
                      <button
                        type='button'
                        className='text-primary font-medium hover:underline'
                        onClick={() =>
                          setAutoSelected(fetchedResult.addable_models)
                        }
                      >
                        {t('Select all')}
                      </button>
                      <button
                        type='button'
                        className='text-muted-foreground hover:text-foreground'
                        onClick={() => setAutoSelected([])}
                      >
                        {t('Clear')}
                      </button>
                    </div>
                  )}
                </div>

                {fetchedResult.addable_models.length === 0 ? (
                  <p className='text-muted-foreground px-3 py-6 text-center text-xs'>
                    {t('No new registered models available to add from upstream.')}
                  </p>
                ) : (
                  <div className='max-h-56 divide-y overflow-y-auto'>
                    {fetchedResult.addable_models.map((name) => {
                      const checked = autoSelected.includes(name)
                      return (
                        <label
                          key={name}
                          className='hover:bg-muted/30 flex cursor-pointer items-center justify-between gap-2 px-3 py-2'
                        >
                          <div className='flex items-center gap-2'>
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(val) =>
                                toggleAutoModel(name, Boolean(val))
                              }
                            />
                            <span className='text-foreground font-mono text-xs font-semibold'>
                              {name}
                            </span>
                          </div>
                          <Badge variant='secondary' className='text-[10px]'>
                            {t('System registered')}
                          </Badge>
                        </label>
                      )
                    })}
                  </div>
                )}

                {fetchedResult.already_mounted_models.length > 0 && (
                  <div className='bg-muted/20 border-t px-3 py-2 text-xs'>
                    <span className='text-muted-foreground font-medium'>
                      {t('Already in this passage ({{count}})', {
                        count: fetchedResult.already_mounted_models.length,
                      })}
                      :{' '}
                    </span>
                    <span className='text-muted-foreground font-mono text-[11px]'>
                      {fetchedResult.already_mounted_models.join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* Tab 2: Manually add models */}
          <TabsContent value='manual' className='flex flex-col gap-3'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <div className='relative min-w-56 flex-1'>
                <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2' />
                <Input
                  aria-label={t('Search registered system models')}
                  className='h-8 pr-7 pl-8 text-xs'
                  placeholder={t('Search registered system models...')}
                  value={manualSearch}
                  onChange={(e) => setManualSearch(e.target.value)}
                />
                {manualSearch && (
                  <button
                    type='button'
                    aria-label={t('Clear search')}
                    onClick={() => setManualSearch('')}
                    className='text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2'
                  >
                    <X className='size-3.5' />
                  </button>
                )}
              </div>
              <div className='flex items-center gap-2 text-xs'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='h-8 px-2.5 text-xs'
                  disabled={!selectableManualModels.length}
                  onClick={() =>
                    setManualSelected((prev) => [
                      ...new Set([...prev, ...selectableManualModels]),
                    ])
                  }
                >
                  {t('Select all')} ({selectableManualModels.length})
                </Button>
                {manualSelected.length > 0 && (
                  <Button
                    type='button'
                    variant='ghost'
                    size='sm'
                    className='h-8 px-2 text-xs'
                    onClick={() => setManualSelected([])}
                  >
                    {t('Clear')}
                  </Button>
                )}
              </div>
            </div>

            <div className='bg-card overflow-hidden rounded-xl border'>
              {!filteredSystemModels.length ? (
                <div className='space-y-1 px-4 py-8 text-center text-xs'>
                  <p className='text-foreground font-medium'>
                    {manualSearch.trim()
                      ? t(
                          'Model "{{name}}" is not registered in the system and cannot be added.',
                          { name: manualSearch.trim() }
                        )
                      : t('No registered system models found.')}
                  </p>
                  <p className='text-muted-foreground text-[11px]'>
                    {t(
                      'To mount a new model, register its model ID in Model Metadata first.'
                    )}
                  </p>
                </div>
              ) : (
                <div className='max-h-72 divide-y overflow-y-auto'>
                  {filteredSystemModels.map((item) => {
                    const isMounted = mountedSet.has(item.model_name)
                    const checked =
                      isMounted || manualSelected.includes(item.model_name)
                    const vendorLabel = item.vendor_id
                      ? props.vendorMap.get(item.vendor_id)
                      : undefined

                    return (
                      <label
                        key={item.model_name}
                        className={cn(
                          'flex items-center justify-between gap-2 px-3 py-2',
                          isMounted
                            ? 'bg-muted/25 cursor-not-allowed opacity-65'
                            : 'hover:bg-muted/30 cursor-pointer'
                        )}
                      >
                        <div className='flex min-w-0 items-center gap-2'>
                          <Checkbox
                            checked={checked}
                            disabled={isMounted}
                            onCheckedChange={(val) =>
                              toggleManualModel(item.model_name, Boolean(val))
                            }
                          />
                          <span className='text-foreground truncate font-mono text-xs font-semibold'>
                            {item.model_name}
                          </span>
                        </div>
                        <div className='flex shrink-0 items-center gap-1.5'>
                          {vendorLabel && (
                            <Badge
                              variant='outline'
                              className='text-[10px] font-normal'
                            >
                              {vendorLabel}
                            </Badge>
                          )}
                          {isMounted && (
                            <Badge
                              variant='secondary'
                              className='text-[10px] font-normal'
                            >
                              {t('Already mounted')}
                            </Badge>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Dialog>
  )
}
