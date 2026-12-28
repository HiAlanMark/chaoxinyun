import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Info,
  Layers,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { mediaFormat } from '@/features/chaoxinyun/formats'
import type { PricingModel } from '@/features/pricing/types'
import { cn } from '@/lib/utils'

import {
  getChannelPricing,
  saveChannelPricing,
  type ChannelPricingChannel,
  type ChannelPricingData,
  type ChannelPricingRule,
} from '../api'
import {
  annotateAdjacentModelBlocks,
  buildGroupModelDiscountRows,
  buildPassageChannels,
  ensureSingleModelAuthorizedOnPassage,
  fmtRate,
  isChannelRuleInvalid,
  isEffectiveGroupModelAllowed,
  resolveGroupRate,
  sanitizeRuleForChannel,
  toggleGroupModelAccessOnRule,
} from './channel-pricing-helpers'
import { ModelPricePreview, SheetRateInput } from './channel-pricing-sheet'
import { describeDiscountPercent } from './discount-reference'

function resolveRowResolutions(
  model: PricingModel,
  rule: ChannelPricingRule
): string[] {
  const cap = rule.capabilities?.[model.model_name]
  if (cap?.resolutions && cap.resolutions.length > 0) {
    return cap.resolutions
  }
  const schemaEnum = model.billing_usage_schema?.resolution?.enum
  if (schemaEnum && schemaEnum.length > 0) {
    return schemaEnum
  }
  const fmtLevels = mediaFormat(model.model_name)?.levels
  return fmtLevels ? [...fmtLevels] : []
}

type FilterScope = 'all' | 'custom' | 'multi'

export type GroupModelDiscountsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialGroup: string
  allGroups: string[]
  groupDefaultRates: Record<string, number>
  restrictedGroups?: string[]
  hasUnsavedParentGroupChanges?: boolean
  pricingData?: ChannelPricingData
}

export function GroupModelDiscountsDialog(
  props: GroupModelDiscountsDialogProps
) {
  if (!props.open) return null
  return <GroupModelDiscountsDialogBody {...props} />
}

function GroupModelDiscountsDialogBody(props: GroupModelDiscountsDialogProps) {
  const { t } = useTranslation()
  const client = useQueryClient()

  const [activeGroup, setActiveGroup] = useState(props.initialGroup)
  const [search, setSearch] = useState('')
  const [filterScope, setFilterScope] = useState<FilterScope>('all')
  const [showDisabledPassages, setShowDisabledPassages] = useState(false)
  const [batchPct, setBatchPct] = useState<number | undefined>(undefined)
  const [drafts, setDrafts] = useState<Record<number, ChannelPricingRule>>({})

  const data = props.pricingData
  const isRestricted = Boolean(props.restrictedGroups?.includes(activeGroup))
  const groupDefaultRatio = props.groupDefaultRates[activeGroup] ?? 1
  const groupDefaultPct = Number(fmtRate(groupDefaultRatio * 100))

  const ruleMap = useMemo(() => {
    const map = new Map<number, ChannelPricingRule>()
    for (const r of data?.rules ?? []) {
      map.set(r.channel_id, r)
    }
    return map
  }, [data?.rules])

  const { passages: allPassages } = useMemo(
    () => buildPassageChannels(data?.channels ?? [], data?.rules ?? [], drafts),
    [data?.channels, data?.rules, drafts]
  )

  const hasEnabledPassages = allPassages.some((ch) => ch.status === 1)
  const disabledPassageCount = allPassages.filter(
    (ch) => ch.status !== 1
  ).length

  const scopedPassages = useMemo(
    () =>
      allPassages.filter(
        (ch) => showDisabledPassages || !hasEnabledPassages || ch.status === 1
      ),
    [allPassages, showDisabledPassages, hasEnabledPassages]
  )

  const allSortedRows = useMemo(
    () => buildGroupModelDiscountRows(scopedPassages, ruleMap, drafts),
    [scopedPassages, ruleMap, drafts]
  )

  const visibleRows = useMemo(() => {
    const kw = search.trim().toLowerCase()
    const filteredPassagesAndModels = allSortedRows.filter((row) => {
      const rule = drafts[row.channel.id] ??
        ruleMap.get(row.channel.id) ?? { channel_id: row.channel.id }
      const hasCustomOverride =
        rule.group_model_ratios?.[activeGroup]?.[row.model.model_name] !==
        undefined

      if (filterScope === 'custom' && !hasCustomOverride) return false
      if (filterScope === 'multi' && row.modelRowSpanCount <= 1) return false

      if (!kw) return true
      const mapped = row.channel.model_mapping?.[row.model.model_name] ?? ''
      const memberText = (row.channel.member_channels ?? [])
        .map((m) => `#${m.id} ${m.name}`)
        .join(' ')
      return (
        row.model.model_name.toLowerCase().includes(kw) ||
        row.publicPassageName.toLowerCase().includes(kw) ||
        row.channel.name.toLowerCase().includes(kw) ||
        `#${row.channel.id}`.includes(kw) ||
        mapped.toLowerCase().includes(kw) ||
        memberText.toLowerCase().includes(kw)
      )
    })

    return annotateAdjacentModelBlocks(filteredPassagesAndModels)
  }, [allSortedRows, drafts, ruleMap, activeGroup, filterScope, search])

  const stats = useMemo(() => {
    const distinctModels = new Set<string>()
    let customCount = 0
    let openCount = 0
    let multiInterfaceRows = 0
    for (const row of allSortedRows) {
      distinctModels.add(row.model.model_name)
      if (row.modelRowSpanCount > 1) multiInterfaceRows += 1
      const rule = drafts[row.channel.id] ??
        ruleMap.get(row.channel.id) ?? { channel_id: row.channel.id }
      if (
        rule.group_model_ratios?.[activeGroup]?.[row.model.model_name] !==
        undefined
      ) {
        customCount += 1
      }
      if (
        isEffectiveGroupModelAllowed(
          rule,
          activeGroup,
          row.model.model_name,
          isRestricted
        )
      ) {
        openCount += 1
      }
    }
    return {
      totalRows: allSortedRows.length,
      distinctModelCount: distinctModels.size,
      customCount,
      openCount,
      multiInterfaceRows,
    }
  }, [allSortedRows, drafts, ruleMap, activeGroup, isRestricted])

  const dirtyChannelIds = useMemo(
    () => Object.keys(drafts).map(Number),
    [drafts]
  )

  const hasInvalidDraft = useMemo(
    () => dirtyChannelIds.some((id) => isChannelRuleInvalid(drafts[id])),
    [dirtyChannelIds, drafts]
  )

  const lowPriceCount = useMemo(() => {
    let count = 0
    for (const id of dirtyChannelIds) {
      const rule = drafts[id]
      if (!rule) continue
      for (const models of Object.values(rule.group_model_ratios ?? {})) {
        for (const val of Object.values(models)) {
          if (val !== undefined && val < 0.2) count += 1
        }
      }
    }
    return count
  }, [dirtyChannelIds, drafts])

  const channelById = useMemo(() => {
    const map = new Map<number, ChannelPricingChannel>()
    for (const ch of data?.channels ?? []) map.set(ch.id, ch)
    for (const p of allPassages) map.set(p.id, p)
    return map
  }, [data?.channels, allPassages])

  const setModelRateOnRule = (
    ch: ChannelPricingChannel,
    baseRule: ChannelPricingRule,
    modelName: string,
    pct?: number
  ): ChannelPricingRule => {
    let workingRule: ChannelPricingRule = { ...baseRule, channel_id: ch.id }
    if (pct !== undefined) {
      workingRule = ensureSingleModelAuthorizedOnPassage(
        ch,
        workingRule,
        activeGroup,
        modelName,
        isRestricted
      )
    }
    const nextGroupModels = {
      ...workingRule.group_model_ratios?.[activeGroup],
    }
    if (pct === undefined) {
      delete nextGroupModels[modelName]
    } else {
      nextGroupModels[modelName] = pct / 100
    }
    const nextAllGroupModels = { ...workingRule.group_model_ratios }
    if (Object.keys(nextGroupModels).length > 0) {
      nextAllGroupModels[activeGroup] = nextGroupModels
    } else {
      delete nextAllGroupModels[activeGroup]
    }
    return {
      ...workingRule,
      group_model_ratios:
        Object.keys(nextAllGroupModels).length > 0
          ? nextAllGroupModels
          : undefined,
    }
  }

  const handleUpdateSingleRowRate = (
    ch: ChannelPricingChannel,
    modelName: string,
    pct?: number
  ) => {
    setDrafts((prev) => {
      const current = prev[ch.id] ??
        ruleMap.get(ch.id) ?? { channel_id: ch.id }
      return {
        ...prev,
        [ch.id]: setModelRateOnRule(ch, current, modelName, pct),
      }
    })
  }

  const handleSyncSameModelRate = (modelName: string, pct?: number) => {
    setDrafts((prev) => {
      const next = { ...prev }
      for (const row of allSortedRows) {
        if (row.model.model_name !== modelName) continue
        const current = next[row.channel.id] ??
          ruleMap.get(row.channel.id) ?? { channel_id: row.channel.id }
        next[row.channel.id] = setModelRateOnRule(
          row.channel,
          current,
          modelName,
          pct
        )
      }
      return next
    })
  }

  const handleToggleRowAccess = (
    ch: ChannelPricingChannel,
    modelName: string,
    nextAllowed: boolean,
    fallbackRate: number
  ) => {
    setDrafts((prev) => {
      const current = prev[ch.id] ??
        ruleMap.get(ch.id) ?? { channel_id: ch.id }

      if (nextAllowed) {
        let opened = ensureSingleModelAuthorizedOnPassage(
          ch,
          current,
          activeGroup,
          modelName,
          isRestricted
        )
        if (
          isRestricted &&
          !isEffectiveGroupModelAllowed(
            opened,
            activeGroup,
            modelName,
            isRestricted
          )
        ) {
          opened = setModelRateOnRule(
            ch,
            opened,
            modelName,
            Number(fmtRate(fallbackRate * 100))
          )
        }
        return { ...prev, [ch.id]: opened }
      }

      let closed = toggleGroupModelAccessOnRule(
        current,
        activeGroup,
        modelName,
        false
      )
      if (isRestricted) {
        const nextGroupModels = {
          ...closed.group_model_ratios?.[activeGroup],
        }
        delete nextGroupModels[modelName]
        const nextAll = { ...closed.group_model_ratios }
        if (Object.keys(nextGroupModels).length > 0) {
          nextAll[activeGroup] = nextGroupModels
        } else {
          delete nextAll[activeGroup]
        }
        const passageStillAuthorizes = Boolean(
          closed.allowed_groups?.includes(activeGroup) ||
            closed.group_ratios?.[activeGroup] !== undefined
        )
        let nextDisabledMap = closed.group_disabled_models
        if (!passageStillAuthorizes && nextDisabledMap?.[activeGroup]) {
          const copy = { ...nextDisabledMap }
          const rest = copy[activeGroup].filter((m) => m !== modelName)
          if (rest.length > 0) copy[activeGroup] = rest
          else delete copy[activeGroup]
          nextDisabledMap = Object.keys(copy).length > 0 ? copy : undefined
        }
        closed = {
          ...closed,
          group_model_ratios:
            Object.keys(nextAll).length > 0 ? nextAll : undefined,
          group_disabled_models: nextDisabledMap,
        }
      }
      return { ...prev, [ch.id]: { ...closed, channel_id: ch.id } }
    })
  }

  const handleApplyBatchToVisible = (pct?: number) => {
    if (!visibleRows.length) return
    setDrafts((prev) => {
      const next = { ...prev }
      for (const row of visibleRows) {
        const current = next[row.channel.id] ??
          ruleMap.get(row.channel.id) ?? { channel_id: row.channel.id }
        next[row.channel.id] = setModelRateOnRule(
          row.channel,
          current,
          row.model.model_name,
          pct
        )
      }
      return next
    })
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!data) return []
      let currentRevision = data.revision
      const savedIds: number[] = []
      for (const id of dirtyChannelIds) {
        const draft = drafts[id]
        const ch = channelById.get(id)
        if (!draft || !ch) continue
        const augmentedChannel: ChannelPricingChannel = {
          ...ch,
          groups: {
            ...props.groupDefaultRates,
            ...ch.groups,
          },
        }
        const cleanRule = sanitizeRuleForChannel(draft, augmentedChannel)
        await saveChannelPricing(cleanRule, currentRevision)
        savedIds.push(id)
        const latest = await client.fetchQuery({
          queryKey: ['channel-pricing'],
          queryFn: getChannelPricing,
          staleTime: 0,
        })
        currentRevision = latest.revision
      }
      return savedIds
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['channel-pricing'] }),
        client.invalidateQueries({ queryKey: ['pricing'] }),
        client.invalidateQueries({ queryKey: ['operation-options'] }),
      ])
      setDrafts({})
      toast.success(t('Channel pricing saved'))
      props.onOpenChange(false)
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ['channel-pricing'] })
      toast.error(t('Check prices or reload to get the latest changes.'))
    },
  })

  const exchange = data?.exchange && data.exchange > 0 ? data.exchange : 1
  const badBatchPct =
    batchPct === undefined ||
    !Number.isFinite(batchPct) ||
    batchPct < 0 ||
    batchPct > 1000

  const groupTitleLabel =
    activeGroup === 'default'
      ? `${t('Default group')} (default)`
      : activeGroup

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={`${t('All-model discount details')} · ${groupTitleLabel}`}
      description={t(
        'Each row is Interface + Model with identical models grouped adjacently. User-group discounts apply directly off the official base price (never stacked).'
      )}
      contentClassName='max-h-[92vh] sm:max-w-6xl'
      footer={
        <div className='flex w-full flex-wrap items-center justify-between gap-2'>
          <div className='min-w-0 flex-1 text-left text-xs'>
            {lowPriceCount > 0 && (
              <span className='inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300'>
                <AlertTriangle className='size-3.5 shrink-0' />
                {t(
                  'Low-price check: {{count}} items are set below 20% or free. Please verify before saving.',
                  { count: lowPriceCount }
                )}
              </span>
            )}
          </div>
          <div className='flex items-center gap-2'>
            {dirtyChannelIds.length > 0 && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={saveMutation.isPending}
                onClick={() => setDrafts({})}
              >
                {t('Reset all changes')}
              </Button>
            )}
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={saveMutation.isPending}
              onClick={() => props.onOpenChange(false)}
            >
              {t('Cancel')}
            </Button>
            <Button
              type='button'
              size='sm'
              disabled={
                !dirtyChannelIds.length ||
                hasInvalidDraft ||
                saveMutation.isPending
              }
              onClick={() => saveMutation.mutate()}
            >
              {t('Save changes')}
              {dirtyChannelIds.length > 0 && (
                <span className='bg-primary-foreground/20 ml-1 rounded-full px-1.5 text-xs tabular-nums'>
                  {dirtyChannelIds.length}
                </span>
              )}
            </Button>
          </div>
        </div>
      }
    >
      <div className='flex min-w-0 flex-col gap-3 text-[13px]'>
        {/* Top Group Summary & Filter Bar */}
        <div className='bg-muted/35 flex flex-col gap-2.5 rounded-xl border p-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex flex-wrap items-center gap-2'>
              {props.allGroups.length > 1 && (
                <div className='flex items-center gap-1.5'>
                  <span className='text-muted-foreground text-xs font-medium'>
                    {t('Target customer group')}:
                  </span>
                  <NativeSelect
                    size='sm'
                    aria-label={t('Target customer group')}
                    className='w-44 text-xs font-semibold'
                    value={activeGroup}
                    onChange={(e) => setActiveGroup(e.target.value)}
                  >
                    {props.allGroups.map((g) => (
                      <NativeSelectOption key={g} value={g}>
                        {g === 'default' ? `${t('Default group')} (default)` : g}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}

              <Badge variant='secondary' className='text-xs'>
                {t('Default group rate')}: {groupDefaultPct}%
              </Badge>

              {isRestricted && (
                <Badge variant='warning' className='gap-1 text-xs'>
                  <ShieldCheck className='size-3' />
                  {t('Whitelist-only mode')}
                </Badge>
              )}

              <Badge variant='outline' className='text-xs font-normal'>
                {t('{{rows}} interface-model rows ({{models}} models)', {
                  rows: stats.totalRows,
                  models: stats.distinctModelCount,
                })}
              </Badge>

              <Badge variant='outline' className='text-xs font-normal'>
                {t('Accessible models: {{allowed}} / {{total}}', {
                  allowed: stats.openCount,
                  total: stats.totalRows,
                })}
              </Badge>

              {stats.customCount > 0 && (
                <Badge variant='default' className='text-xs'>
                  {t('{{count}} custom overrides', {
                    count: stats.customCount,
                  })}
                </Badge>
              )}
            </div>

            {disabledPassageCount > 0 && hasEnabledPassages && (
              <Button
                type='button'
                size='sm'
                variant={showDisabledPassages ? 'secondary' : 'ghost'}
                className='h-7 px-2.5 text-xs'
                onClick={() => setShowDisabledPassages((prev) => !prev)}
              >
                {t('Show disabled channels ({{count}})', {
                  count: disabledPassageCount,
                })}
              </Button>
            )}
          </div>

          {props.hasUnsavedParentGroupChanges && (
            <div className='flex items-center gap-1.5 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 text-xs text-blue-800 dark:text-blue-200'>
              <Info className='size-3.5 shrink-0' />
              <span>
                {t(
                  'Note: You have unsaved default group rate changes in the outer table. Remember to save group settings after closing this dialog.'
                )}
              </span>
            </div>
          )}

          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='flex flex-wrap items-center gap-1.5'>
              <div className='relative w-60'>
                <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2' />
                <Input
                  aria-label={t('Search model or interface')}
                  className='h-8 pr-7 pl-8 text-xs'
                  placeholder={t('Search model or interface...')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    type='button'
                    aria-label={t('Clear search')}
                    onClick={() => setSearch('')}
                    className='text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2'
                  >
                    <X className='size-3.5' />
                  </button>
                )}
              </div>

              <Button
                type='button'
                size='sm'
                variant={filterScope === 'all' ? 'default' : 'outline'}
                className='h-8 px-2.5 text-xs'
                onClick={() => setFilterScope('all')}
              >
                {t('All ({{count}})', { count: stats.totalRows })}
              </Button>
              <Button
                type='button'
                size='sm'
                variant={filterScope === 'custom' ? 'default' : 'outline'}
                className='h-8 px-2.5 text-xs'
                onClick={() => setFilterScope('custom')}
              >
                {t('Custom overrides ({{count}})', {
                  count: stats.customCount,
                })}
              </Button>
              {stats.multiInterfaceRows > 0 && (
                <Button
                  type='button'
                  size='sm'
                  variant={filterScope === 'multi' ? 'default' : 'outline'}
                  className='h-8 px-2.5 text-xs'
                  onClick={() => setFilterScope('multi')}
                >
                  {t('Same model across interfaces ({{count}})', {
                    count: stats.multiInterfaceRows,
                  })}
                </Button>
              )}
            </div>

            {/* Batch Fill Filtered Rows */}
            <div className='flex flex-wrap items-center gap-1.5'>
              <div className='flex items-center gap-1'>
                <Input
                  aria-label={t('Batch discount (%)')}
                  type='number'
                  min={0}
                  max={1000}
                  step='any'
                  placeholder={t('Batch %')}
                  className='h-8 w-20 px-2 text-xs tabular-nums'
                  value={batchPct ?? ''}
                  onChange={(e) =>
                    setBatchPct(
                      e.target.value === ''
                        ? undefined
                        : e.target.valueAsNumber
                    )
                  }
                />
                <span className='text-muted-foreground text-xs'>%</span>
              </div>
              <Button
                type='button'
                size='sm'
                variant='outline'
                className='h-8 px-2.5 text-xs'
                disabled={badBatchPct || !visibleRows.length}
                onClick={() => handleApplyBatchToVisible(batchPct)}
              >
                {t('Apply to filtered ({{count}})', {
                  count: visibleRows.length,
                })}
              </Button>
              <Button
                type='button'
                size='sm'
                variant='ghost'
                className='h-8 px-2 text-xs'
                disabled={!visibleRows.length}
                onClick={() => handleApplyBatchToVisible(undefined)}
              >
                {t('Clear filtered overrides')}
              </Button>
            </div>
          </div>
        </div>

        {/* Main Spreadsheet Table: Interface + Model (Same Model Adjacent) */}
        <div className='bg-card relative max-h-[56vh] w-full overflow-auto rounded-xl border shadow-xs'>
          {!visibleRows.length ? (
            <p className='text-muted-foreground py-10 text-center text-xs'>
              {t('No matching interface + model rows found.')}
            </p>
          ) : (
            <table className='w-full min-w-[900px] border-collapse text-[13px] tabular-nums'>
              <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
                <tr className='border-b-2 border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-900'>
                  <th
                    scope='col'
                    className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Interface / Passage')}
                  </th>
                  <th
                    scope='col'
                    className='min-w-56 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Model')}
                  </th>
                  <th
                    scope='col'
                    className='min-w-36 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Official base price')}
                  </th>
                  <th
                    scope='col'
                    className='min-w-28 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Access')}
                  </th>
                  <th
                    scope='col'
                    className='min-w-60 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Model rate (%)')}
                  </th>
                  <th
                    scope='col'
                    className='min-w-36 px-3 py-2.5 text-left font-semibold whitespace-nowrap'
                  >
                    {t('Discounted final price')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, rowIdx) => {
                  const ch = row.channel
                  const m = row.model
                  const name = m.model_name
                  const rule = drafts[ch.id] ??
                    ruleMap.get(ch.id) ?? { channel_id: ch.id }
                  const rowAllowed = isEffectiveGroupModelAllowed(
                    rule,
                    activeGroup,
                    name,
                    isRestricted
                  )
                  const resolved = resolveGroupRate(
                    {
                      ...ch,
                      groups: {
                        ...ch.groups,
                        [activeGroup]: groupDefaultRatio,
                      },
                    },
                    rule,
                    activeGroup,
                    name
                  )
                  const isModelOverride = resolved.source === 'model'
                  const effPct = Number(fmtRate(resolved.rate * 100))
                  const cellHint = describeDiscountPercent(effPct, t)
                  const resolutions = resolveRowResolutions(m, rule)
                  const mappedUpstream = ch.model_mapping?.[name]
                  const members = ch.member_channels ?? []
                  const showMemberHint =
                    members.length > 1 ||
                    (Boolean(rule.label?.trim()) &&
                      rule.label?.trim() !== ch.name)
                  const isEvenModelBlock = row.modelGroupIndex % 2 === 0

                  let sourceText = t('Inherits passage default ({{pct}}%)', {
                    pct: fmtRate(resolved.rate * 100),
                  })
                  if (resolved.source === 'model') {
                    sourceText = t('Single-model custom rate')
                  } else if (resolved.source === 'channel') {
                    sourceText = t('Inherits passage discount ({{pct}}%)', {
                      pct: fmtRate(resolved.rate * 100),
                    })
                  } else if (resolved.source === 'group') {
                    sourceText = t('Inherits group default ({{pct}}%)', {
                      pct: fmtRate(resolved.rate * 100),
                    })
                  }

                  let rowBgClass = 'bg-white dark:bg-slate-950'
                  if (isEvenModelBlock) {
                    rowBgClass = 'bg-slate-50/75 dark:bg-slate-900/45'
                  }
                  if (rowAllowed && isModelOverride) {
                    rowBgClass = 'bg-blue-50/80 dark:bg-blue-950/35'
                  }
                  if (rowAllowed && cellHint?.level === 'warning') {
                    rowBgClass = 'bg-amber-50/85 dark:bg-amber-950/35'
                  }

                  let topBorderClass =
                    'border-t border-dashed border-slate-200 dark:border-slate-800'
                  if (rowIdx === 0) {
                    topBorderClass = ''
                  } else if (row.isFirstOfModel) {
                    topBorderClass =
                      'border-t-2 border-slate-300 dark:border-slate-700'
                  }

                  return (
                    <tr
                      key={row.key}
                      data-testid={`group-model-row-${ch.id}-${name}`}
                      className={cn(
                        'transition-colors hover:bg-blue-50/45 dark:hover:bg-slate-800/55',
                        rowBgClass,
                        topBorderClass,
                        !rowAllowed && 'opacity-60'
                      )}
                    >
                      {/* Column 1: Interface / Passage */}
                      <td
                        className={cn(
                          'border-r px-3 py-2.5 align-middle',
                          row.modelRowSpanCount > 1 &&
                            'shadow-[inset_3px_0_0_var(--primary)]'
                        )}
                      >
                        <div className='flex flex-wrap items-center gap-1.5'>
                          <span className='bg-muted text-foreground inline-flex h-5 items-center justify-center rounded px-1.5 font-mono text-[11px] font-semibold'>
                            #{ch.id}
                          </span>
                          <span className='text-foreground font-semibold'>
                            {row.publicPassageName}
                          </span>
                          {ch.status !== 1 && (
                            <Badge
                              variant='outline'
                              className='px-1 py-0 text-[10px]'
                            >
                              {t('Disabled')}
                            </Badge>
                          )}
                        </div>
                        {showMemberHint && (
                          <div className='text-muted-foreground mt-0.5 text-[11px]'>
                            {members
                              .map((mem) => `#${mem.id} ${mem.name}`)
                              .join(' + ')}
                          </div>
                        )}
                      </td>

                      {/* Column 2: Model (Same models stacked adjacently) */}
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex flex-wrap items-center gap-1.5'>
                          <span className='bg-primary/10 text-primary inline-flex h-4.5 min-w-7 items-center justify-center rounded px-1 font-mono text-[10px] font-semibold'>
                            M{String(row.modelGroupIndex).padStart(2, '0')}
                          </span>
                          <b className='text-foreground break-all'>{name}</b>
                          {row.isFirstOfModel && row.modelRowSpanCount > 1 && (
                            <Badge
                              variant='secondary'
                              className='gap-1 px-1.5 py-0 text-[10px] font-normal'
                            >
                              <Layers className='size-2.5' />
                              {t('{{count}} interfaces', {
                                count: row.modelRowSpanCount,
                              })}
                            </Badge>
                          )}
                        </div>
                        {mappedUpstream && mappedUpstream !== name && (
                          <div className='text-muted-foreground mt-0.5 font-mono text-[11px]'>
                            {t('Upstream')}: {mappedUpstream}
                          </div>
                        )}
                      </td>

                      {/* Column 3: Official Base Price */}
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='text-foreground font-medium'>
                          <ModelPricePreview
                            model={m}
                            exchange={exchange}
                            stage='list'
                            group={activeGroup}
                            enabledResolutions={resolutions}
                          />
                        </div>
                      </td>

                      {/* Column 4: Access Switch */}
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <label className='inline-flex cursor-pointer items-center gap-1.5'>
                          <Switch
                            size='sm'
                            checked={rowAllowed}
                            aria-label={`#${ch.id} ${name} ${activeGroup} ${t('Allow model for this group')}`}
                            onCheckedChange={(checked) =>
                              handleToggleRowAccess(
                                ch,
                                name,
                                checked,
                                resolved.inherited
                              )
                            }
                          />
                          <span
                            className={cn(
                              'text-xs font-medium whitespace-nowrap',
                              rowAllowed
                                ? 'text-foreground'
                                : 'text-muted-foreground'
                            )}
                          >
                            {rowAllowed
                              ? t('Open to this group')
                              : t('Closed for this group')}
                          </span>
                        </label>
                      </td>

                      {/* Column 5: Discount (%) Input */}
                      <td className='border-r px-3 py-2.5 align-middle'>
                        <div className='flex flex-wrap items-center gap-1.5'>
                          <div className='flex items-center gap-1'>
                            <SheetRateInput
                              label={`#${ch.id} ${name} ${activeGroup} ${t('Model rate (%)')}`}
                              value={
                                isModelOverride
                                  ? Number(fmtRate(resolved.rate * 100))
                                  : undefined
                              }
                              max={1000}
                              hint={fmtRate(resolved.inherited * 100)}
                              highlighted={isModelOverride}
                              widthClass='w-20'
                              onChange={(val) =>
                                handleUpdateSingleRowRate(ch, name, val)
                              }
                            />
                            <span className='text-muted-foreground'>%</span>
                          </div>

                          {cellHint && cellHint.level !== 'normal' && (
                            <span
                              className={cn(
                                'rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap',
                                cellHint.level === 'warning'
                                  ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                  : 'bg-primary/15 text-primary'
                              )}
                            >
                              {cellHint.badgeText}
                            </span>
                          )}

                          {isModelOverride && (
                            <button
                              type='button'
                              title={t('Restore inherited rate')}
                              aria-label={`#${ch.id} ${name} ${t('Restore inherited rate')}`}
                              className='text-muted-foreground hover:text-foreground inline-flex size-6 items-center justify-center rounded border'
                              onClick={() =>
                                handleUpdateSingleRowRate(ch, name, undefined)
                              }
                            >
                              <RotateCcw className='size-3' />
                            </button>
                          )}

                          {isModelOverride && row.modelRowSpanCount > 1 && (
                            <button
                              type='button'
                              className='text-primary text-[11px] font-medium whitespace-nowrap underline-offset-2 hover:underline'
                              onClick={() =>
                                handleSyncSameModelRate(
                                  name,
                                  Number(fmtRate(resolved.rate * 100))
                                )
                              }
                            >
                              {t('Sync same model')}
                            </button>
                          )}
                        </div>
                        <div className='text-muted-foreground mt-0.5 text-[11px]'>
                          {sourceText}
                        </div>
                        {cellHint?.warningText && isModelOverride && (
                          <div className='mt-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300'>
                            {cellHint.warningText}
                          </div>
                        )}
                      </td>

                      {/* Column 6: Final CNY Price */}
                      <td className='px-3 py-2.5 align-middle'>
                        {!rowAllowed ? (
                          <span className='text-muted-foreground text-xs'>
                            {t('Closed for this group')}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              'text-xs font-semibold',
                              resolved.rate < 1
                                ? 'text-primary'
                                : 'text-foreground'
                            )}
                          >
                            <ModelPricePreview
                              model={m}
                              groupRate={resolved.rate}
                              exchange={exchange}
                              stage='final'
                              group={activeGroup}
                              enabledResolutions={resolutions}
                            />
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </Dialog>
  )
}
