import { useQuery } from '@tanstack/react-query'
import { Code2, Plus, Undo2 } from 'lucide-react'
import { memo, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  buildPricingChanges,
  useModelPricing,
  useSaveModelPricing,
  type ModelPricingConfig,
} from '@/features/model-pricing/api'
import { defaultPricingCurrency } from '@/features/model-pricing/currency'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import { getChannelPricing } from '../api'
import {
  applyBaseRowDraftsToOptions,
  isModelBaseDraftInvalid,
  parseModelBaseItems,
  summarizeModelBaseDraft,
  type BaseSheetCategory,
  type BoundChannelBadge,
  type ModelBaseRowDraft,
  type ParsedModelBaseItem,
} from './model-base-pricing-helpers'

function createInitialNewModelDraft(
  trimmed: string,
  kind: BaseSheetCategory
): ModelBaseRowDraft {
  if (kind === 'video-second') {
    return {
      modelName: trimmed,
      category: 'video-second',
      secMode: 'tiered',
      res720: 0.6,
      res1080: 1,
      unitKind: 'request',
      tokenStorage: 'expr',
    }
  }
  if (kind === 'video-token') {
    return {
      modelName: trimmed,
      category: 'video-token',
      secMode: 'tiered',
      tok480Text: 46,
      tok480Vid: 28,
      tok720Text: 46,
      tok720Vid: 28,
      unitKind: 'request',
      tokenStorage: 'expr',
    }
  }
  if (kind === 'image-request') {
    return {
      modelName: trimmed,
      category: 'image-request',
      secMode: 'flat',
      unitKind: 'request',
      unitPrice: 0.2,
      tokenStorage: 'expr',
    }
  }
  return {
    modelName: trimmed,
    category: 'text-token',
    secMode: 'flat',
    unitKind: 'request',
    tokenStorage: 'expr',
    inputPer1M: 2,
    outputPer1M: 8,
  }
}

const fmtShortMoney = (n: number) => Number(n.toFixed(2)).toString()

function CellPriceInput(props: {
  label: string
  value?: number
  onChange: (v?: number) => void
  placeholder?: string
  highlighted?: boolean
  widthClass?: string
}) {
  return (
    <Input
      aria-label={props.label}
      type='number'
      step='any'
      min={0}
      max={1e8}
      placeholder={props.placeholder ?? '—'}
      value={props.value ?? ''}
      onChange={(e) =>
        props.onChange(
          e.target.value === '' ? undefined : e.target.valueAsNumber
        )
      }
      className={cn(
        'h-8 shrink-0 px-2.5 text-[13px] tabular-nums',
        props.widthClass ?? 'w-24',
        props.highlighted && 'border-primary/60 bg-background font-semibold'
      )}
    />
  )
}

const ModelNameStickyCell = memo(function ModelNameStickyCell(props: {
  modelName: string
  channels: BoundChannelBadge[]
  isDirty: boolean
}) {
  const { t } = useTranslation()
  const liveChannels = props.channels.filter((c) => c.status === 1)
  const disabledChannels = props.channels.filter((c) => c.status !== 1)

  return (
    <td
      className={cn(
        'sticky left-0 z-10 border-r bg-white px-3 py-2.5 align-top shadow-[2px_0_4px_-2px_rgba(15,23,42,0.1)] group-hover:bg-slate-50 dark:bg-slate-950 dark:group-hover:bg-slate-900',
        props.isDirty && 'bg-blue-50 dark:bg-blue-950'
      )}
    >
      <div className='flex flex-wrap items-center gap-1.5'>
        <span className='text-foreground max-w-56 font-semibold break-all whitespace-normal'>
          {props.modelName}
        </span>
        {props.isDirty && (
          <Badge variant='default' className='h-4 px-1.5 text-[10px]'>
            {t('Modified')}
          </Badge>
        )}
      </div>
      <div className='mt-1.5 flex flex-wrap gap-1'>
        {liveChannels.map((c) => (
          <span
            key={c.id}
            className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-xs'
          >
            #{c.id} {c.name}
          </span>
        ))}
        {!liveChannels.length &&
          disabledChannels.map((c) => (
            <span
              key={c.id}
              className='text-muted-foreground rounded border px-1.5 py-0.5 text-xs'
            >
              #{c.id} ({t('Disabled')})
            </span>
          ))}
        {!props.channels.length && (
          <span className='text-muted-foreground text-xs'>
            {t('Not bound to active channel')}
          </span>
        )}
      </div>
    </td>
  )
})

export function ModelBasePricingCard(props: {
  onSwitchAdvanced?: () => void
  onSavedConfig?: (config: ModelPricingConfig) => void
}) {
  const { t } = useTranslation()
  const pricingQuery = useModelPricing([])
  const channelQuery = useQuery({
    queryKey: ['channel-pricing'],
    queryFn: getChannelPricing,
    refetchOnWindowFocus: false,
  })
  const savePricing = useSaveModelPricing()

  const [baselineOverride, setBaselineOverride] =
    useState<ModelPricingConfig | null>(null)
  const baseline = baselineOverride ?? pricingQuery.data ?? null

  const [search, setSearch] = useState('')
  const [showAllPresets, setShowAllPresets] = useState(false)
  const [activeSheet, setActiveSheet] = useState<BaseSheetCategory | 'all'>(
    'all'
  )
  const [drafts, setDrafts] = useState<Record<string, ModelBaseRowDraft>>({})
  const [customRows, setCustomRows] = useState<ParsedModelBaseItem[]>([])
  const [newModelName, setNewModelName] = useState('')
  const [newModelType, setNewModelType] =
    useState<BaseSheetCategory>('video-second')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const currency = defaultPricingCurrency()
  const exchangeRate =
    channelQuery.data?.exchange && channelQuery.data.exchange > 0
      ? channelQuery.data.exchange
      : currency.exchangeRate || 1

  const parsedItems = useMemo(() => {
    if (!baseline) return []
    return parseModelBaseItems(
      baseline,
      channelQuery.data?.channels ?? [],
      exchangeRate
    )
  }, [baseline, channelQuery.data?.channels, exchangeRate])

  const allItems = useMemo(() => {
    const existing = new Set(parsedItems.map((i) => i.modelName))
    const extras = customRows.filter((r) => !existing.has(r.modelName))
    return [...extras, ...parsedItems]
  }, [parsedItems, customRows])

  if (pricingQuery.isError) {
    return (
      <ErrorState
        description={pricingQuery.error.message}
        onRetry={() => void pricingQuery.refetch()}
      />
    )
  }
  if (!baseline || channelQuery.isLoading) return <LoadingState />

  const hasAnyLiveChannelModels = allItems.some((item) => item.isLiveChannel)
  const presetHiddenCount = allItems.filter(
    (item) => !item.isLiveChannel && !drafts[item.modelName]
  ).length

  const scopedItems = allItems.filter((item) => {
    if (drafts[item.modelName]) return true
    if (showAllPresets || !hasAnyLiveChannelModels) return true
    return item.isLiveChannel
  })

  const kw = search.trim().toLowerCase()
  const filteredItems = kw
    ? scopedItems.filter(
        (item) =>
          item.modelName.toLowerCase().includes(kw) ||
          item.channels.some((c) => c.name.toLowerCase().includes(kw))
      )
    : scopedItems

  const getRow = (item: ParsedModelBaseItem) =>
    drafts[item.modelName] ?? item.baseline

  const updateRow = (
    item: ParsedModelBaseItem,
    patch: Partial<ModelBaseRowDraft>
  ) => {
    const current = drafts[item.modelName] ?? item.baseline
    setDrafts((prev) => ({
      ...prev,
      [item.modelName]: { ...current, ...patch },
    }))
  }

  const resetRow = (modelName: string) => {
    setDrafts((prev) => {
      const next = { ...prev }
      delete next[modelName]
      return next
    })
    setCustomRows((prev) => prev.filter((r) => r.modelName !== modelName))
  }

  const handleAddModel = () => {
    const trimmed = newModelName.trim()
    if (!trimmed) return
    const existing = allItems.find((i) => i.modelName === trimmed)
    const initialDraft = createInitialNewModelDraft(trimmed, newModelType)

    if (!existing) {
      setCustomRows((prev) => [
        {
          modelName: trimmed,
          channels: [],
          isLiveChannel: true,
          hasAnyChannel: false,
          baseline: { ...initialDraft, category: 'unset' },
        },
        ...prev,
      ])
    }
    setDrafts((prev) => ({ ...prev, [trimmed]: initialDraft }))
    setNewModelName('')
  }

  const unsetItems = filteredItems.filter(
    (item) => getRow(item).category === 'unset'
  )
  const videoSecItems = filteredItems.filter(
    (item) => getRow(item).category === 'video-second'
  )
  const videoTokItems = filteredItems.filter(
    (item) => getRow(item).category === 'video-token'
  )
  const imageReqItems = filteredItems.filter(
    (item) => getRow(item).category === 'image-request'
  )
  const textTokItems = filteredItems.filter(
    (item) => getRow(item).category === 'text-token'
  )
  const customExprItems = filteredItems.filter(
    (item) => getRow(item).category === 'custom-expr'
  )

  const dirtyNames = Object.keys(drafts)
  const hasInvalidDraft = dirtyNames.some((name) =>
    isModelBaseDraftInvalid(drafts[name])
  )

  const handleConfirmSave = async () => {
    if (!baseline || !dirtyNames.length || hasInvalidDraft) return
    try {
      const nextOptions = applyBaseRowDraftsToOptions(
        baseline,
        drafts,
        exchangeRate
      )
      const changes = buildPricingChanges(
        baseline,
        baseline.options,
        nextOptions
      )
      if (!changes.length) {
        setDrafts({})
        setConfirmOpen(false)
        toast.info(t('No model price changes to save'))
        return
      }
      await savePricing.mutateAsync(changes)
      const refreshed = await pricingQuery.refetch()
      if (refreshed.data) {
        setBaselineOverride(refreshed.data)
        props.onSavedConfig?.(refreshed.data)
      }
      setDrafts({})
      setCustomRows([])
      setConfirmOpen(false)
      toast.success(t('Model pricing saved'))
    } catch (error) {
      setConfirmOpen(false)
      handleServerError(error)
    }
  }

  const showSection = (cat: BaseSheetCategory) =>
    activeSheet === 'all' || activeSheet === cat

  return (
    <div className='flex min-w-0 flex-col gap-4 pb-8 text-[13px]'>
      {/* Top Toolbar */}
      <div className='bg-muted/30 flex shrink-0 flex-col gap-3.5 rounded-xl border p-4'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <p className='text-muted-foreground min-w-0 flex-1 text-[13px] leading-5'>
            {t(
              'Set each model’s official RMB base price directly in the spreadsheet cells below. Channel tariffs and user-group discounts in Channel Pricing multiply on top of these base prices.'
            )}
          </p>
          <div className='flex shrink-0 flex-wrap items-center gap-2'>
            {props.onSwitchAdvanced && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={props.onSwitchAdvanced}
              >
                <Code2 data-icon='inline-start' />
                {t('Advanced formula view')}
              </Button>
            )}
            {dirtyNames.length > 0 && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={savePricing.isPending}
                onClick={() => {
                  setDrafts({})
                  setCustomRows([])
                }}
              >
                {t('Reset all changes')}
              </Button>
            )}
            <Button
              type='button'
              size='sm'
              disabled={
                !dirtyNames.length || hasInvalidDraft || savePricing.isPending
              }
              onClick={() => setConfirmOpen(true)}
            >
              {t('Save model prices')}
              {dirtyNames.length > 0 && (
                <span className='bg-primary-foreground/20 ml-1 rounded-full px-1.5 text-xs tabular-nums'>
                  {dirtyNames.length}
                </span>
              )}
            </Button>
          </div>
        </div>

        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <Input
              className='h-8 w-56 text-xs'
              placeholder={t('Search models')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {hasAnyLiveChannelModels && presetHiddenCount > 0 && (
              <Button
                type='button'
                size='sm'
                variant={showAllPresets ? 'secondary' : 'outline'}
                className='h-8 text-xs'
                onClick={() => setShowAllPresets((prev) => !prev)}
              >
                {showAllPresets
                  ? t('Only show online channel models')
                  : t('Show unused preset models ({{count}})', {
                      count: presetHiddenCount,
                    })}
              </Button>
            )}
          </div>

          {/* Quick Add Model Row */}
          <div className='flex flex-wrap items-center gap-1.5'>
            <Input
              aria-label={t('New model name')}
              className='h-8 w-44 text-xs'
              placeholder={t('New model name')}
              value={newModelName}
              onChange={(e) => setNewModelName(e.target.value)}
            />
            <NativeSelect
              aria-label={t('Billing unit')}
              className='h-8 text-xs'
              value={newModelType}
              onChange={(e) =>
                setNewModelType(e.target.value as BaseSheetCategory)
              }
            >
              <NativeSelectOption value='video-second'>
                {t('Video · Per second (CNY/s)')}
              </NativeSelectOption>
              <NativeSelectOption value='video-token'>
                {t('Video · Per 1M tokens (CNY/1M)')}
              </NativeSelectOption>
              <NativeSelectOption value='image-request'>
                {t('Image / Fixed per request (CNY)')}
              </NativeSelectOption>
              <NativeSelectOption value='text-token'>
                {t('Text · Per 1M tokens (CNY/1M)')}
              </NativeSelectOption>
            </NativeSelect>
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='h-8 text-xs'
              disabled={!newModelName.trim()}
              onClick={handleAddModel}
            >
              <Plus data-icon='inline-start' />
              {t('Add model')}
            </Button>
          </div>
        </div>

        {/* Sheet Category Pills */}
        <div className='flex flex-wrap items-center gap-1.5 pt-0.5'>
          <Button
            type='button'
            size='sm'
            variant={activeSheet === 'all' ? 'default' : 'outline'}
            className='h-7 px-2.5 text-xs'
            onClick={() => setActiveSheet('all')}
          >
            {t('All pricing tables ({{count}})', {
              count: filteredItems.length,
            })}
          </Button>
          {unsetItems.length > 0 && (
            <Button
              type='button'
              size='sm'
              variant={activeSheet === 'unset' ? 'default' : 'outline'}
              className='h-7 px-2.5 text-xs'
              onClick={() => setActiveSheet('unset')}
            >
              {t('Unset price models')} ({unsetItems.length})
            </Button>
          )}
          <Button
            type='button'
            size='sm'
            variant={activeSheet === 'video-second' ? 'default' : 'outline'}
            className='h-7 px-2.5 text-xs'
            onClick={() => setActiveSheet('video-second')}
          >
            {t('Video · Per second (CNY/s)')} ({videoSecItems.length})
          </Button>
          <Button
            type='button'
            size='sm'
            variant={activeSheet === 'video-token' ? 'default' : 'outline'}
            className='h-7 px-2.5 text-xs'
            onClick={() => setActiveSheet('video-token')}
          >
            {t('Video · Per 1M tokens (CNY/1M)')} ({videoTokItems.length})
          </Button>
          <Button
            type='button'
            size='sm'
            variant={activeSheet === 'image-request' ? 'default' : 'outline'}
            className='h-7 px-2.5 text-xs'
            onClick={() => setActiveSheet('image-request')}
          >
            {t('Image / Fixed per request (CNY)')} ({imageReqItems.length})
          </Button>
          <Button
            type='button'
            size='sm'
            variant={activeSheet === 'text-token' ? 'default' : 'outline'}
            className='h-7 px-2.5 text-xs'
            onClick={() => setActiveSheet('text-token')}
          >
            {t('Text · Per 1M tokens (CNY/1M)')} ({textTokItems.length})
          </Button>
        </div>
      </div>

      {hasInvalidDraft && (
        <p
          role='alert'
          className='bg-destructive/10 text-destructive rounded-lg border px-4 py-2 text-xs font-medium'
        >
          {t('Please fill in valid non-negative RMB prices for modified rows.')}
        </p>
      )}

      {/* Sheet 0: Unpriced Online Models (if any) */}
      {showSection('unset') && unsetItems.length > 0 && (
        <section
          aria-label={t('Unset price models')}
          className='border-warning/50 bg-card overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-warning/10 flex items-center justify-between border-b px-4 py-2.5'>
            <h4 className='text-foreground text-sm font-semibold'>
              {t('Unset price models')} ({unsetItems.length})
            </h4>
          </div>
          <div className='divide-y'>
            {unsetItems.map((item) => (
              <div
                key={item.modelName}
                className='flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs'
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <b className='text-foreground'>{item.modelName}</b>
                  {item.channels.map((c) => (
                    <Badge key={c.id} variant='outline'>
                      #{c.id} {c.name}
                    </Badge>
                  ))}
                </div>
                <div className='flex flex-wrap items-center gap-1.5'>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='h-7 text-xs'
                    onClick={() =>
                      updateRow(item, {
                        category: 'video-second',
                        secMode: 'tiered',
                        res720: 0.6,
                        res1080: 1,
                      })
                    }
                  >
                    {t('Video · Per second (CNY/s)')}
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='h-7 text-xs'
                    onClick={() =>
                      updateRow(item, {
                        category: 'video-token',
                        tok480Text: 46,
                        tok480Vid: 28,
                        tok720Text: 46,
                        tok720Vid: 28,
                      })
                    }
                  >
                    {t('Video · Per 1M tokens (CNY/1M)')}
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='h-7 text-xs'
                    onClick={() =>
                      updateRow(item, {
                        category: 'image-request',
                        unitKind: 'request',
                        unitPrice: 0.2,
                      })
                    }
                  >
                    {t('Image / Fixed per request (CNY)')}
                  </Button>
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='h-7 text-xs'
                    onClick={() =>
                      updateRow(item, {
                        category: 'text-token',
                        tokenStorage: 'expr',
                        inputPer1M: 2,
                        outputPer1M: 8,
                      })
                    }
                  >
                    {t('Text · Per 1M tokens (CNY/1M)')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sheet 1: Video Per-Second Table */}
      {showSection('video-second') && videoSecItems.length > 0 && (
        <section
          aria-label={t('Video · Per second (CNY/s)')}
          className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
            <div>
              <h4 className='text-foreground text-sm font-semibold'>
                {t('Video · Per second (CNY/s)')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Fill uniform price per second or per-resolution (480P–4K) prices and optional multimodal input charges in RMB.'
                )}
              </p>
            </div>
            <Badge variant='secondary'>
              {t('{{count}} models', { count: videoSecItems.length })}
            </Badge>
          </div>
          <div className='relative max-h-[70vh] w-full overflow-auto'>
            <table className='w-full border-collapse text-[13px] tabular-nums'>
              <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
                <tr className='border-b bg-slate-100 dark:bg-slate-900'>
                  <th className='sticky left-0 z-30 min-w-56 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'>
                    {t('Model')}
                  </th>
                  <th className='min-w-36 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Pricing tier mode')}
                  </th>
                  <th className='min-w-36 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    480P / {t('Uniform (CNY/s)')}
                  </th>
                  <th className='min-w-32 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    720P (¥/{t('second')})
                  </th>
                  <th className='min-w-32 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    1080P (¥/{t('second')})
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('4K / 4K HDR (CNY/s, optional)')}
                  </th>
                  <th className='min-w-64 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Reference video input surcharge (CNY/s, optional)')}
                  </th>
                  <th className='min-w-52 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Usage cost reference')}
                  </th>
                  <th className='w-16 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                    {t('Actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {videoSecItems.map((item) => {
                  const row = getRow(item)
                  const dirty = !!drafts[item.modelName]
                  const isFlat = row.secMode === 'flat'
                  return (
                    <tr
                      key={item.modelName}
                      className={cn(
                        'group hover:bg-muted/20 border-b transition-colors last:border-b-0',
                        dirty && 'bg-primary/[0.03]'
                      )}
                    >
                      <ModelNameStickyCell
                        modelName={item.modelName}
                        channels={item.channels}
                        isDirty={dirty}
                      />
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <NativeSelect
                          aria-label={`${item.modelName} ${t('Pricing tier mode')}`}
                          className='h-7 text-xs'
                          value={row.secMode}
                          onChange={(e) => {
                            const nextMode = e.target.value as 'flat' | 'tiered'
                            if (nextMode === 'flat') {
                              updateRow(item, {
                                secMode: 'flat',
                                flatSec:
                                  row.flatSec ??
                                  row.res720 ??
                                  row.res480 ??
                                  row.res1080 ??
                                  0.5,
                              })
                            } else {
                              updateRow(item, {
                                secMode: 'tiered',
                                res720: row.res720 ?? row.flatSec ?? 0.6,
                                res1080: row.res1080 ?? row.flatSec ?? 1,
                              })
                            }
                          }}
                        >
                          <NativeSelectOption value='flat'>
                            {t('Uniform per second')}
                          </NativeSelectOption>
                          <NativeSelectOption value='tiered'>
                            {t('By resolution')}
                          </NativeSelectOption>
                        </NativeSelect>
                      </td>

                      {isFlat ? (
                        <>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex items-center gap-1'>
                              <span className='text-muted-foreground'>¥</span>
                              <CellPriceInput
                                label={`${item.modelName} ${t('Uniform (CNY/s)')}`}
                                value={row.flatSec}
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { flatSec: v })}
                              />
                            </div>
                          </td>
                          <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                            {t('Same as uniform')}
                          </td>
                          <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                            {t('Same as uniform')}
                          </td>
                          <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                            —
                          </td>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex flex-wrap items-center gap-2'>
                              <div className='flex items-center gap-1'>
                                <span className='text-muted-foreground text-[11px]'>
                                  {t('Ref video (CNY/s)')}
                                </span>
                                <CellPriceInput
                                  label={`${item.modelName} ${t('Reference video input surcharge (CNY/s, optional)')}`}
                                  value={row.flatInputSec}
                                  placeholder='0'
                                  widthClass='w-16'
                                  highlighted={dirty}
                                  onChange={(v) =>
                                    updateRow(item, { flatInputSec: v })
                                  }
                                />
                              </div>
                              <div className='flex items-center gap-1'>
                                <span className='text-muted-foreground text-[11px]'>
                                  {t('Excess input image (CNY/img, >5)')}
                                </span>
                                <CellPriceInput
                                  label={`${item.modelName} ${t('Excess input image (CNY/img, >5)')}`}
                                  value={row.videoInputImg}
                                  placeholder='0'
                                  widthClass='w-16'
                                  highlighted={dirty}
                                  onChange={(v) =>
                                    updateRow(item, { videoInputImg: v })
                                  }
                                />
                              </div>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex items-center gap-1'>
                              <span className='text-muted-foreground'>¥</span>
                              <CellPriceInput
                                label={`${item.modelName} 480P`}
                                value={row.res480}
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { res480: v })}
                              />
                            </div>
                          </td>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex items-center gap-1'>
                              <span className='text-muted-foreground'>¥</span>
                              <CellPriceInput
                                label={`${item.modelName} 720P`}
                                value={row.res720}
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { res720: v })}
                              />
                            </div>
                          </td>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex items-center gap-1'>
                              <span className='text-muted-foreground'>¥</span>
                              <CellPriceInput
                                label={`${item.modelName} 1080P`}
                                value={row.res1080}
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { res1080: v })}
                              />
                            </div>
                          </td>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex items-center gap-1.5'>
                              <CellPriceInput
                                label={`${item.modelName} 4K`}
                                value={row.res4k}
                                placeholder='4K'
                                widthClass='w-16'
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { res4k: v })}
                              />
                              <CellPriceInput
                                label={`${item.modelName} 4K HDR`}
                                value={row.res4kHdr}
                                placeholder='4K HDR'
                                widthClass='w-16'
                                highlighted={dirty}
                                onChange={(v) =>
                                  updateRow(item, { res4kHdr: v })
                                }
                              />
                            </div>
                          </td>
                          <td className='border-r px-3 py-2.5 align-middle'>
                            <div className='flex flex-wrap items-center gap-1'>
                              <CellPriceInput
                                label={`${item.modelName} 480P input`}
                                value={row.in480}
                                placeholder='480P'
                                widthClass='w-14'
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { in480: v })}
                              />
                              <CellPriceInput
                                label={`${item.modelName} 720P input`}
                                value={row.in720}
                                placeholder='720P'
                                widthClass='w-14'
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { in720: v })}
                              />
                              <CellPriceInput
                                label={`${item.modelName} 1080P input`}
                                value={row.in1080}
                                placeholder='1080P'
                                widthClass='w-14'
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { in1080: v })}
                              />
                              <CellPriceInput
                                label={`${item.modelName} 4K input`}
                                value={row.in4k}
                                placeholder='4K'
                                widthClass='w-14'
                                highlighted={dirty}
                                onChange={(v) => updateRow(item, { in4k: v })}
                              />
                              <CellPriceInput
                                label={`${item.modelName} 4K HDR input`}
                                value={row.in4kHdr}
                                placeholder='HDR'
                                widthClass='w-14'
                                highlighted={dirty}
                                onChange={(v) =>
                                  updateRow(item, { in4kHdr: v })
                                }
                              />
                            </div>
                          </td>
                        </>
                      )}

                      <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                        {isFlat ? (
                          <div>
                            <span>
                              5{t('second')} ≈{' '}
                              <b className='text-foreground'>
                                ¥{fmtShortMoney((row.flatSec ?? 0) * 5)}
                              </b>
                            </span>
                            {((row.flatInputSec ?? 0) > 0 ||
                              (row.videoInputImg ?? 0) > 0) && (
                              <div className='text-muted-foreground mt-0.5 text-[11px]'>
                                {(row.flatInputSec ?? 0) > 0 && (
                                  <span>
                                    +{t('Ref video (CNY/s)')} ¥
                                    {fmtShortMoney(row.flatInputSec ?? 0)}
                                  </span>
                                )}
                                {(row.flatInputSec ?? 0) > 0 &&
                                  (row.videoInputImg ?? 0) > 0 && (
                                    <span> · </span>
                                  )}
                                {(row.videoInputImg ?? 0) > 0 && (
                                  <span>
                                    +{t('Excess input image (CNY/img, >5)')} ¥
                                    {fmtShortMoney(row.videoInputImg ?? 0)}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span>
                              5{t('second')}:{' '}
                              {row.res720 !== undefined && (
                                <>
                                  720P{' '}
                                  <b className='text-foreground'>
                                    ¥{fmtShortMoney(row.res720 * 5)}
                                  </b>{' '}
                                </>
                              )}
                              {row.res1080 !== undefined && (
                                <>
                                  · 1080P{' '}
                                  <b className='text-foreground'>
                                    ¥{fmtShortMoney(row.res1080 * 5)}
                                  </b>
                                </>
                              )}
                              {row.res4k !== undefined && (
                                <>
                                  {' '}
                                  · 4K{' '}
                                  <b className='text-foreground'>
                                    ¥{fmtShortMoney(row.res4k * 5)}
                                  </b>
                                </>
                              )}
                            </span>
                            {(row.in720 ?? 0) > 0 && (
                              <div className='text-muted-foreground mt-0.5 text-[11px]'>
                                +{t('Ref video (CNY/s)')} 720P ¥
                                {fmtShortMoney(row.in720 ?? 0)}
                              </div>
                            )}
                          </div>
                        )}
                        {((row.flatSec ?? 0) > 20 ||
                          (row.res720 ?? 0) > 20 ||
                          (row.res1080 ?? 0) > 20) && (
                          <div className='mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300'>
                            {t('High per-second price — check unit is CNY/s')}
                          </div>
                        )}
                      </td>

                      <td className='px-3 py-2.5 text-right align-middle'>
                        {dirty && (
                          <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='h-7 px-2 text-xs'
                            onClick={() => resetRow(item.modelName)}
                          >
                            <Undo2 className='size-3.5' />
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sheet 2: Video Per-1M-Token Table (Seedance series) */}
      {showSection('video-token') && videoTokItems.length > 0 && (
        <section
          aria-label={t('Video · Per 1M tokens (CNY/1M)')}
          className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
            <div>
              <h4 className='text-foreground text-sm font-semibold'>
                {t('Video · Per 1M tokens (CNY/1M)')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Left box = Text/Image-to-Video price; Right box = With reference video input price (RMB per 1M tokens).'
                )}
              </p>
            </div>
            <Badge variant='secondary'>
              {t('{{count}} models', { count: videoTokItems.length })}
            </Badge>
          </div>
          <div className='relative max-h-[70vh] w-full overflow-auto'>
            <table className='w-full border-collapse text-[13px] tabular-nums'>
              <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
                <tr className='border-b bg-slate-100 dark:bg-slate-900'>
                  <th className='sticky left-0 z-30 min-w-56 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'>
                    {t('Model')}
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    <div>480P (¥/1M)</div>
                    <div className='text-muted-foreground text-[11px] font-normal'>
                      {t('Standard / With ref video')}
                    </div>
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    <div>720P (¥/1M)</div>
                    <div className='text-muted-foreground text-[11px] font-normal'>
                      {t('Standard / With ref video')}
                    </div>
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    <div>1080P (¥/1M)</div>
                    <div className='text-muted-foreground text-[11px] font-normal'>
                      {t('Standard / With ref video')}
                    </div>
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    <div>4K (¥/1M)</div>
                    <div className='text-muted-foreground text-[11px] font-normal'>
                      {t('Standard / With ref video')}
                    </div>
                  </th>
                  <th className='min-w-56 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Usage cost reference')}
                  </th>
                  <th className='w-16 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                    {t('Actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {videoTokItems.map((item) => {
                  const row = getRow(item)
                  const dirty = !!drafts[item.modelName]
                  return (
                    <tr
                      key={item.modelName}
                      className={cn(
                        'group hover:bg-muted/20 border-b transition-colors last:border-b-0',
                        dirty && 'bg-primary/[0.03]'
                      )}
                    >
                      <ModelNameStickyCell
                        modelName={item.modelName}
                        channels={item.channels}
                        isDirty={dirty}
                      />
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <CellPriceInput
                            label={`${item.modelName} 480P standard`}
                            value={row.tok480Text}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) =>
                              updateRow(item, { tok480Text: v })
                            }
                          />
                          <span className='text-muted-foreground'>/</span>
                          <CellPriceInput
                            label={`${item.modelName} 480P video`}
                            value={row.tok480Vid}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { tok480Vid: v })}
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <CellPriceInput
                            label={`${item.modelName} 720P standard`}
                            value={row.tok720Text}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) =>
                              updateRow(item, { tok720Text: v })
                            }
                          />
                          <span className='text-muted-foreground'>/</span>
                          <CellPriceInput
                            label={`${item.modelName} 720P video`}
                            value={row.tok720Vid}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { tok720Vid: v })}
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <CellPriceInput
                            label={`${item.modelName} 1080P standard`}
                            value={row.tok1080Text}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) =>
                              updateRow(item, { tok1080Text: v })
                            }
                          />
                          <span className='text-muted-foreground'>/</span>
                          <CellPriceInput
                            label={`${item.modelName} 1080P video`}
                            value={row.tok1080Vid}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) =>
                              updateRow(item, { tok1080Vid: v })
                            }
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <CellPriceInput
                            label={`${item.modelName} 4K standard`}
                            value={row.tok4kText}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { tok4kText: v })}
                          />
                          <span className='text-muted-foreground'>/</span>
                          <CellPriceInput
                            label={`${item.modelName} 4K video`}
                            value={row.tok4kVid}
                            widthClass='w-16'
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { tok4kVid: v })}
                          />
                        </div>
                      </td>
                      <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                        <span>
                          5{t('second')} 720P(≈110K) ≈{' '}
                          <b className='text-foreground'>
                            ¥
                            {fmtShortMoney(
                              ((row.tok720Text ?? row.tok480Text ?? 0) * 11) /
                                100
                            )}
                          </b>
                        </span>
                        {[
                          row.tok480Text,
                          row.tok720Text,
                          row.tok1080Text,
                        ].some((v) => v !== undefined && v > 0 && v < 5) && (
                          <div className='mt-0.5 max-w-52 text-[10px] leading-tight font-medium whitespace-normal text-amber-700 dark:text-amber-300'>
                            {t(
                              'Unit is CNY per 1M tokens (typically 15–80). Confirm this is not a per-second price.'
                            )}
                          </div>
                        )}
                      </td>
                      <td className='px-3 py-2.5 text-right align-middle'>
                        {dirty && (
                          <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='h-7 px-2 text-xs'
                            onClick={() => resetRow(item.modelName)}
                          >
                            <Undo2 className='size-3.5' />
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sheet 3: Image & Per-Request Models */}
      {showSection('image-request') && imageReqItems.length > 0 && (
        <section
          aria-label={t('Image / Fixed per request (CNY)')}
          className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
            <div>
              <h4 className='text-foreground text-sm font-semibold'>
                {t('Image / Fixed per request (CNY)')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Official RMB price per generated image or per request.'
                )}
              </p>
            </div>
            <Badge variant='secondary'>
              {t('{{count}} models', { count: imageReqItems.length })}
            </Badge>
          </div>
          <div className='relative max-h-[70vh] w-full overflow-auto'>
            <table className='w-full border-collapse text-[13px] tabular-nums'>
              <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
                <tr className='border-b bg-slate-100 dark:bg-slate-900'>
                  <th className='sticky left-0 z-30 min-w-56 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'>
                    {t('Model')}
                  </th>
                  <th className='min-w-36 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Billing unit')}
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Official unit price (CNY)')}
                  </th>
                  <th className='min-w-48 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Reference image input (CNY/image, optional)')}
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Usage cost reference')}
                  </th>
                  <th className='w-16 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                    {t('Actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {imageReqItems.map((item) => {
                  const row = getRow(item)
                  const dirty = !!drafts[item.modelName]
                  return (
                    <tr
                      key={item.modelName}
                      className={cn(
                        'group hover:bg-muted/20 border-b transition-colors last:border-b-0',
                        dirty && 'bg-primary/[0.03]'
                      )}
                    >
                      <ModelNameStickyCell
                        modelName={item.modelName}
                        channels={item.channels}
                        isDirty={dirty}
                      />
                      <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                        {row.unitKind === 'image'
                          ? t('Per generated image')
                          : t('Per request')}
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <span className='text-muted-foreground'>¥</span>
                          <CellPriceInput
                            label={`${item.modelName} ${t('Official unit price (CNY)')}`}
                            value={row.unitPrice}
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { unitPrice: v })}
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        {row.unitKind === 'image' ? (
                          <div className='flex items-center gap-1'>
                            <span className='text-muted-foreground'>¥</span>
                            <CellPriceInput
                              label={`${item.modelName} ${t('Reference image input (CNY/image, optional)')}`}
                              value={row.inputImagePrice}
                              placeholder='0'
                              highlighted={dirty}
                              onChange={(v) =>
                                updateRow(item, { inputImagePrice: v })
                              }
                            />
                          </div>
                        ) : (
                          <span className='text-muted-foreground'>—</span>
                        )}
                      </td>
                      <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                        1× ={' '}
                        <b className='text-foreground'>
                          ¥{fmtShortMoney(row.unitPrice ?? 0)}
                        </b>{' '}
                        · 4× ={' '}
                        <b className='text-foreground'>
                          ¥{fmtShortMoney((row.unitPrice ?? 0) * 4)}
                        </b>
                      </td>
                      <td className='px-3 py-2.5 text-right align-middle'>
                        {dirty && (
                          <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='h-7 px-2 text-xs'
                            onClick={() => resetRow(item.modelName)}
                          >
                            <Undo2 className='size-3.5' />
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sheet 4: Text / Chat Per-1M-Token Models */}
      {showSection('text-token') && textTokItems.length > 0 && (
        <section
          aria-label={t('Text · Per 1M tokens (CNY/1M)')}
          className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
            <div>
              <h4 className='text-foreground text-sm font-semibold'>
                {t('Text · Per 1M tokens (CNY/1M)')}
              </h4>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Official RMB price per 1,000,000 input and output tokens.'
                )}
              </p>
            </div>
            <Badge variant='secondary'>
              {t('{{count}} models', { count: textTokItems.length })}
            </Badge>
          </div>
          <div className='relative max-h-[70vh] w-full overflow-auto'>
            <table className='w-full border-collapse text-[13px] tabular-nums'>
              <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
                <tr className='border-b bg-slate-100 dark:bg-slate-900'>
                  <th className='sticky left-0 z-30 min-w-56 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'>
                    {t('Model')}
                  </th>
                  <th className='min-w-40 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Input (CNY / 1M tokens)')}
                  </th>
                  <th className='min-w-40 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Output (CNY / 1M tokens)')}
                  </th>
                  <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Cache hit (CNY / 1M tokens, optional)')}
                  </th>
                  <th className='min-w-48 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                    {t('Usage cost reference')}
                  </th>
                  <th className='w-16 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                    {t('Actions')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {textTokItems.map((item) => {
                  const row = getRow(item)
                  const dirty = !!drafts[item.modelName]
                  return (
                    <tr
                      key={item.modelName}
                      className={cn(
                        'group hover:bg-muted/20 border-b transition-colors last:border-b-0',
                        dirty && 'bg-primary/[0.03]'
                      )}
                    >
                      <ModelNameStickyCell
                        modelName={item.modelName}
                        channels={item.channels}
                        isDirty={dirty}
                      />
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <span className='text-muted-foreground'>¥</span>
                          <CellPriceInput
                            label={`${item.modelName} ${t('Input')}`}
                            value={row.inputPer1M}
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { inputPer1M: v })}
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <span className='text-muted-foreground'>¥</span>
                          <CellPriceInput
                            label={`${item.modelName} ${t('Output')}`}
                            value={row.outputPer1M}
                            highlighted={dirty}
                            onChange={(v) =>
                              updateRow(item, { outputPer1M: v })
                            }
                          />
                        </div>
                      </td>
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex items-center gap-1'>
                          <span className='text-muted-foreground'>¥</span>
                          <CellPriceInput
                            label={`${item.modelName} ${t('Cache hit (CNY / 1M tokens, optional)')}`}
                            value={row.cachePer1M}
                            placeholder='—'
                            highlighted={dirty}
                            onChange={(v) => updateRow(item, { cachePer1M: v })}
                          />
                        </div>
                      </td>
                      <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                        1K+1K tokens ≈{' '}
                        <b className='text-foreground'>
                          ¥
                          {Number(
                            (
                              ((row.inputPer1M ?? 0) + (row.outputPer1M ?? 0)) /
                              1000
                            ).toFixed(4)
                          )}
                        </b>
                      </td>
                      <td className='px-3 py-2.5 text-right align-middle'>
                        {dirty && (
                          <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='h-7 px-2 text-xs'
                            onClick={() => resetRow(item.modelName)}
                          >
                            <Undo2 className='size-3.5' />
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sheet 5: Custom Time/Context Formula Models (only shown if present in current filter) */}
      {activeSheet === 'all' && customExprItems.length > 0 && (
        <section
          aria-label={t('Custom formula models')}
          className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
        >
          <div className='bg-muted/30 flex items-center justify-between border-b px-4 py-3'>
            <h4 className='text-foreground text-sm font-semibold'>
              {t('Custom formula models')} ({customExprItems.length})
            </h4>
            {props.onSwitchAdvanced && (
              <Button
                type='button'
                size='sm'
                variant='outline'
                onClick={props.onSwitchAdvanced}
              >
                {t('Advanced formula view')}
              </Button>
            )}
          </div>
          <div className='divide-y'>
            {customExprItems.map((item) => (
              <div
                key={item.modelName}
                className='flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs'
              >
                <b className='text-foreground'>{item.modelName}</b>
                <code className='text-muted-foreground max-w-2xl truncate'>
                  {item.baseline.customExprSummary}
                </code>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`${t('Save model prices')} (${dirtyNames.length})`}
        desc={
          <div className='space-y-2 text-xs'>
            <p>
              {t(
                'Confirm updating the official RMB base prices for the following models:'
              )}
            </p>
            <ul className='bg-muted/40 max-h-56 space-y-1.5 overflow-y-auto rounded-lg border p-2.5'>
              {dirtyNames.map((name) => {
                const baseItem = allItems.find((i) => i.modelName === name)
                const beforeText = baseItem
                  ? summarizeModelBaseDraft(baseItem.baseline)
                  : '—'
                const afterText = summarizeModelBaseDraft(drafts[name])
                return (
                  <li key={name} className='flex flex-col gap-0.5'>
                    <b className='text-foreground'>{name}</b>
                    <span className='text-muted-foreground tabular-nums'>
                      {beforeText} →{' '}
                      <span className='text-primary font-semibold'>
                        {afterText}
                      </span>
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        }
        handleConfirm={() => void handleConfirmSave()}
        isLoading={savePricing.isPending}
      />
    </div>
  )
}
