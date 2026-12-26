import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react'
import { Fragment, lazy, memo, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { MultiSelect } from '@/components/multi-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { mediaFormat } from '@/features/chaoxinyun/formats'
import { billingKind } from '@/features/pricing/lib/estimate'
import type { PricingModel } from '@/features/pricing/types'
import { UsageQuote } from '@/features/pricing/usage-quote'
import { cn } from '@/lib/utils'

import type {
  ChannelBase,
  ChannelModelCapability,
  ChannelPricingChannel,
  ChannelPricingRule,
} from '../api'
import {
  fmtRate,
  GROUP_COLUMNS_PER_PAGE,
  hasGroupDiscountOnChannel,
  isChannelRuleInvalid,
  isGroupAllowedOnRule,
  isGroupModelAllowedOnRule,
  paginateGroupSlots,
  resolveGroupRate,
  resolveRuleMemberIds,
  resolveTariffScale,
  setModelExclusiveGroupsOnRule,
  sortChannelGroups,
  toggleGroupModelAccessOnRule,
  toggleSingleGroupVisibilityOnRule,
} from './channel-pricing-helpers'
import { describeDiscountPercent } from './discount-reference'

const GroupPricingSection = lazy(async () => ({
  default: (await import('@/features/pricing/components/model-details'))
    .GroupPricingSection,
}))

export function SheetRateInput(props: {
  label: string
  value?: number
  onChange: (n?: number) => void
  max?: number
  min?: number
  hint?: string
  highlighted?: boolean
  widthClass?: string
}) {
  const max = props.max ?? 100
  const min = props.min ?? 0
  return (
    <Input
      aria-label={props.label}
      type='number'
      step='any'
      min={min}
      max={max}
      placeholder={props.hint}
      value={props.value ?? ''}
      onChange={(e) =>
        props.onChange(
          e.target.value === '' ? undefined : e.target.valueAsNumber
        )
      }
      className={cn(
        'h-7 px-2 text-xs tabular-nums',
        props.widthClass ?? 'w-20',
        props.highlighted && 'border-primary/50 bg-background font-semibold'
      )}
    />
  )
}

export const ModelPricePreview = memo(function ModelPricePreview(props: {
  model: PricingModel
  exchange: number
  stage: 'list' | 'channel' | 'final'
  group: string
  base?: ChannelBase
  scale?: number
  groupRate?: number
  expandable?: boolean
}) {
  const { t } = useTranslation()
  const base = props.stage === 'list' ? undefined : props.base
  // Direct single-layer discount off the official base price (never multiply scale * groupRate).
  let multiplier = 1
  if (props.stage === 'channel') {
    multiplier = props.scale ?? 1
  } else if (props.stage === 'final') {
    multiplier = props.groupRate ?? 1
  }
  const kind = billingKind(props.model)

  if (props.stage === 'final' && multiplier === 0) {
    return (
      <span>
        <span>¥0</span>{' '}
        <span className='text-[11px]'>({t('Free of charge')})</span>
      </span>
    )
  }

  if (kind === 'request') {
    const unit = base?.request_cny ?? (props.model.model_price ?? 0) * props.exchange
    return <span>¥{fmtRate(unit * multiplier)}</span>
  }

  if (kind === 'token') {
    const inUnit =
      base?.input_cny ?? props.model.model_ratio * 2 * props.exchange
    const outUnit =
      base?.output_cny ??
      props.model.model_ratio * 2 * props.model.completion_ratio * props.exchange
    return (
      <span>
        ¥{fmtRate(inUnit * multiplier)} / ¥{fmtRate(outUnit * multiplier)}
      </span>
    )
  }

  const groupName = props.group || 'default'
  const compactFallback = (
    <span>
      {t('Usage rules')} × {fmtRate(multiplier * 100)}%
    </span>
  )

  return (
    <UsageQuote
      model={{
        ...props.model,
        enable_groups: [groupName],
        group_ratio: { [groupName]: multiplier },
      }}
      options={{
        unit: 'M',
        group: groupName,
        recharge: false,
        rate: props.exchange,
        exchange: props.exchange,
      }}
      fallback={
        props.expandable ? (
          <details className='max-w-xs whitespace-normal'>
            <summary className='cursor-pointer'>
              {t('Usage rules')} × {fmtRate(multiplier * 100)}%
            </summary>
            <Suspense fallback={null}>
              <GroupPricingSection
                hideTitle
                viewerPricing
                model={{ ...props.model, enable_groups: [groupName] }}
                groupRatio={{ [groupName]: multiplier }}
                usableGroup={{
                  [groupName]: { desc: groupName, ratio: multiplier },
                }}
                autoGroups={[]}
                priceRate={props.exchange}
                usdExchangeRate={props.exchange}
                tokenUnit='M'
                showRechargePrice={false}
              />
            </Suspense>
          </details>
        ) : (
          compactFallback
        )
      }
    />
  )
})

export type UpstreamPricingSheetProps = {
  channel: ChannelPricingChannel
  allRawChannels?: ChannelPricingChannel[]
  secondaryToPrimary?: Map<number, number>
  rule: ChannelPricingRule
  savedRule?: ChannelPricingRule
  exchange: number
  vendorMap: Map<number, string>
  modelFilter: string
  groupFilter: string
  filterVersion?: number
  onGroupFilterChange?: (value: string) => void
  onlyDiscountedGroups: boolean
  isDirty: boolean
  isSaving: boolean
  onChangeRule: (channelId: number, next: ChannelPricingRule) => void
  onResetChannel: (channelId: number) => void
  onSaveChannel: (channelId: number) => void
  onOpenCreateGroup?: (channelId: number) => void
}

export const UpstreamPricingSheet = memo(function UpstreamPricingSheet(
  props: UpstreamPricingSheetProps
) {
  const { t } = useTranslation()
  const [manualModels, setManualModels] = useState<Record<string, boolean>>({})
  const [expandedModelAccess, setExpandedModelAccess] = useState<
    Record<string, boolean>
  >({})
  const [expandedModelSpecs, setExpandedModelSpecs] = useState<
    Record<string, boolean>
  >({})
  const [localGroupSearch, setLocalGroupSearch] = useState('')
  const [addGroupOpen, setAddGroupOpen] = useState(false)
  const [addGroupQuery, setAddGroupQuery] = useState('')

  const ch = props.channel
  const rule = props.rule
  const allModels = ch.models ?? []
  const vendorName = (m: PricingModel) =>
    m.vendor_name || (m.vendor_id ? props.vendorMap.get(m.vendor_id) : '') || ''

  const keyword = props.modelFilter.trim().toLowerCase()
  const visibleModels = keyword
    ? allModels.filter((m) =>
        [m.model_name, vendorName(m)].some((field) =>
          field.toLowerCase().includes(keyword)
        )
      )
    : allModels

  const orderedGroups = useMemo(() => sortChannelGroups(ch), [ch])
  const activeGroups = useMemo(
    () => orderedGroups.filter((g) => isGroupAllowedOnRule(g, rule)),
    [orderedGroups, rule]
  )
  const addableGroups = useMemo(
    () => orderedGroups.filter((g) => !isGroupAllowedOnRule(g, rule)),
    [orderedGroups, rule]
  )
  const filteredAddableGroups = useMemo(() => {
    const q = addGroupQuery.trim().toLowerCase()
    if (!q) return addableGroups
    return addableGroups.filter((g) => {
      const defaultAlias =
        g === 'default' &&
        ('默认折扣'.includes(q) || '默认用户组'.includes(q))
      return g.toLowerCase().includes(q) || defaultAlias
    })
  }, [addableGroups, addGroupQuery])

  const effectiveSearch =
    props.onGroupFilterChange !== undefined
      ? props.groupFilter
      : localGroupSearch
  const groupKeyword = effectiveSearch.trim().toLowerCase()
  const filterScopeKey = `${props.filterVersion ?? 0}::${groupKeyword}::${String(props.onlyDiscountedGroups)}`
  const [pageState, setPageState] = useState({
    scopeKey: filterScopeKey,
    page: 1,
  })
  const groupPage = pageState.scopeKey === filterScopeKey ? pageState.page : 1
  const setGroupPage = (updater: number | ((prev: number) => number)) => {
    setPageState((prev) => {
      const base = prev.scopeKey === filterScopeKey ? prev.page : 1
      const nextPage = typeof updater === 'function' ? updater(base) : updater
      return { scopeKey: filterScopeKey, page: nextPage }
    })
  }
  const setEffectiveSearch = (val: string) => {
    if (props.onGroupFilterChange) {
      props.onGroupFilterChange(val)
    } else {
      setLocalGroupSearch(val)
      setPageState({
        scopeKey: `0::${val.trim().toLowerCase()}::${String(props.onlyDiscountedGroups)}`,
        page: 1,
      })
    }
  }

  const matchedGroups = useMemo(
    () =>
      activeGroups.filter((g) => {
        if (groupKeyword) {
          const defaultAlias =
            g === 'default' &&
            ('默认折扣'.includes(groupKeyword) ||
              '默认用户组'.includes(groupKeyword))
          if (!g.toLowerCase().includes(groupKeyword) && !defaultAlias) {
            return false
          }
        }
        if (props.onlyDiscountedGroups) {
          const baseRule = props.savedRule ?? rule
          return (
            hasGroupDiscountOnChannel(g, ch, baseRule) ||
            hasGroupDiscountOnChannel(g, ch, rule)
          )
        }
        return true
      }),
    [
      activeGroups,
      groupKeyword,
      props.onlyDiscountedGroups,
      props.savedRule,
      ch,
      rule,
    ]
  )

  const {
    slots: pageGroupSlots,
    currentPage,
    totalPages,
  } = useMemo(
    () => paginateGroupSlots(matchedGroups, groupPage, GROUP_COLUMNS_PER_PAGE),
    [matchedGroups, groupPage]
  )

  const pageSlotEntries = useMemo(() => {
    const out: Array<{ slotKey: string; group: string | null }> = []
    let pos = 0
    for (const g of pageGroupSlots) {
      pos += 1
      out.push({
        slotKey: g ?? `empty-p${currentPage}-s${pos}`,
        group: g,
      })
    }
    return out
  }, [pageGroupSlots, currentPage])

  const groupSelectOptions = useMemo(
    () =>
      activeGroups.map((g) => ({
        value: g,
        label: g === 'default' ? `${t('Default group')} (default)` : g,
        hint: `${fmtRate((ch.groups[g] ?? 1) * 100)}%`,
      })),
    [activeGroups, ch.groups, t]
  )

  const defaultScale = rule.default_scale ?? 1
  const invalid = isChannelRuleInvalid(rule)
  const primaryGroup = activeGroups[0] ?? orderedGroups[0] ?? 'default'

  const patchRule = (patch: Partial<ChannelPricingRule>) => {
    props.onChangeRule(ch.id, { ...rule, ...patch, channel_id: ch.id })
  }

  const handleAddGroupToPassage = (group: string) => {
    const nextRule = toggleSingleGroupVisibilityOnRule(
      rule,
      orderedGroups,
      group,
      true
    )
    props.onChangeRule(ch.id, nextRule)
    const nextActive = orderedGroups.filter((g) =>
      isGroupAllowedOnRule(g, nextRule)
    )
    const targetIdx = nextActive.indexOf(group)
    if (effectiveSearch && !group.toLowerCase().includes(groupKeyword)) {
      setEffectiveSearch('')
    }
    if (targetIdx >= 0) {
      setGroupPage(Math.floor(targetIdx / GROUP_COLUMNS_PER_PAGE) + 1)
    }
    setAddGroupQuery('')
    setAddGroupOpen(false)
  }

  const handleAddAllGroupsToPassage = () => {
    patchRule({ allowed_groups: [...orderedGroups].sort() })
    setAddGroupQuery('')
    setAddGroupOpen(false)
  }

  const updateBase = (modelName: string, base?: ChannelBase) => {
    const nextBases = { ...rule.bases }
    if (base) nextBases[modelName] = base
    else delete nextBases[modelName]
    patchRule({ bases: nextBases })
  }

  const updateChannelGroupRate = (group: string, pct?: number) => {
    const next = { ...rule.group_ratios }
    if (pct === undefined) delete next[group]
    else next[group] = pct / 100
    patchRule({ group_ratios: next })
  }

  const updateModelGroupRate = (
    group: string,
    modelName: string,
    pct?: number
  ) => {
    const currentGroupMap = { ...rule.group_model_ratios?.[group] }
    if (pct === undefined) delete currentGroupMap[modelName]
    else currentGroupMap[modelName] = pct / 100
    const nextAll = { ...rule.group_model_ratios }
    if (Object.keys(currentGroupMap).length > 0) {
      nextAll[group] = currentGroupMap
    } else {
      delete nextAll[group]
    }
    patchRule({ group_model_ratios: nextAll })
  }

  const resolveCandidateResolutions = (m: PricingModel): string[] => {
    const schemaEnum = m.billing_usage_schema?.resolution?.enum
    if (schemaEnum && schemaEnum.length > 0) return schemaEnum
    const fmtLevels = mediaFormat(m.model_name)?.levels
    if (fmtLevels && fmtLevels.length > 0) return [...fmtLevels]
    return []
  }

  const resolveCandidateFormats = (m: PricingModel): string[] => {
    const fmtList = mediaFormat(m.model_name)?.formats
    if (fmtList && fmtList.length > 0) return [...fmtList]
    return ['MP4', 'MOV']
  }

  const currentMemberIds = useMemo(
    () => resolveRuleMemberIds(rule, ch.id),
    [rule, ch.id]
  )

  const selectableUpstreamOptions = useMemo(() => {
    const rawList = props.allRawChannels ?? []
    return rawList
      .filter((raw) => {
        if (raw.id === ch.id) return false
        const owner = props.secondaryToPrimary?.get(raw.id)
        return owner === undefined || owner === ch.id
      })
      .map((raw) => ({
        value: String(raw.id),
        label: `#${raw.id} · ${raw.name}`,
        hint: `${raw.models?.length ?? 0} ${t('models')}`,
      }))
  }, [props.allRawChannels, props.secondaryToPrimary, ch.id, t])

  const updateCapability = (
    modelName: string,
    updater: (prev: ChannelModelCapability) => ChannelModelCapability
  ) => {
    const current = rule.capabilities?.[modelName] ?? {}
    const updated = updater(current)
    const nextAll = { ...rule.capabilities }
    const hasAny =
      (updated.resolutions?.length ?? 0) > 0 ||
      (updated.formats?.length ?? 0) > 0 ||
      (updated.ratios?.length ?? 0) > 0 ||
      Boolean(updated.duration?.trim()) ||
      Boolean(updated.note?.trim())
    if (hasAny) {
      nextAll[modelName] = updated
    } else {
      delete nextAll[modelName]
    }
    patchRule({
      capabilities: Object.keys(nextAll).length > 0 ? nextAll : undefined,
    })
  }

  const renderChannelPriceEditor = (m: PricingModel) => {
    const name = m.model_name
    const b = rule.bases?.[name]
    const kind = billingKind(m)
    const isManual = !!manualModels[name]

    if (
      b?.input_cny === undefined &&
      b?.request_cny === undefined &&
      (!isManual || kind === 'variable')
    ) {
      return (
        <div className='flex flex-wrap items-center gap-1.5'>
          <div className='flex items-center gap-1'>
            <SheetRateInput
              label={`${name} ${t('Model tariff (%)')}`}
              value={
                b?.scale === undefined
                  ? undefined
                  : Number(fmtRate(b.scale * 100))
              }
              max={10000}
              hint={fmtRate(defaultScale * 100)}
              highlighted={b?.scale !== undefined}
              widthClass='w-16 px-2'
              onChange={(v) =>
                updateBase(name, v === undefined ? undefined : { scale: v / 100 })
              }
            />
            <span className='text-muted-foreground'>%</span>
          </div>
          {kind !== 'variable' && b?.scale === undefined && (
            <Button
              type='button'
              size='sm'
              variant='link'
              className='h-auto p-0 text-[11px]'
              onClick={() =>
                setManualModels((prev) => ({ ...prev, [name]: true }))
              }
            >
              {t('Set a fixed price')}
            </Button>
          )}
          {b?.scale !== undefined && (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              className='h-6 px-1.5 text-[11px]'
              onClick={() => updateBase(name, undefined)}
            >
              {t('Reset base price')}
            </Button>
          )}
        </div>
      )
    }

    if (kind === 'request') {
      return (
        <div className='flex flex-wrap items-center gap-1.5'>
          <div className='flex items-center gap-1'>
            <span className='text-muted-foreground'>¥</span>
            <SheetRateInput
              label={`${name} ¥`}
              max={1e8}
              value={b?.request_cny}
              hint={fmtRate((m.model_price ?? 0) * props.exchange)}
              highlighted={b?.request_cny !== undefined}
              widthClass='w-16 px-2'
              onChange={(v) =>
                updateBase(
                  name,
                  v === undefined ? undefined : { request_cny: v }
                )
              }
            />
          </div>
          <Button
            type='button'
            size='sm'
            variant='ghost'
            className='h-6 px-1.5 text-[11px]'
            onClick={() => {
              setManualModels((prev) => ({ ...prev, [name]: false }))
              updateBase(name, undefined)
            }}
          >
            {t('Reset base price')}
          </Button>
        </div>
      )
    }

    const defaultIn = Number(fmtRate(m.model_ratio * 2 * props.exchange))
    const defaultOut = Number(
      fmtRate(m.model_ratio * 2 * m.completion_ratio * props.exchange)
    )
    return (
      <div className='flex flex-col gap-1'>
        <div className='flex items-center gap-1'>
          <SheetRateInput
            label={`${name} ${t('Input')}`}
            min={1e-9}
            max={1e8}
            value={b?.input_cny}
            hint={String(defaultIn)}
            highlighted={b?.input_cny !== undefined}
            widthClass='w-18'
            onChange={(v) =>
              updateBase(
                name,
                v === undefined
                  ? undefined
                  : { input_cny: v, output_cny: b?.output_cny ?? defaultOut }
              )
            }
          />
          <span className='text-muted-foreground'>/</span>
          <SheetRateInput
            label={`${name} ${t('Output')}`}
            max={1e8}
            value={b?.output_cny}
            hint={String(defaultOut)}
            highlighted={b?.output_cny !== undefined}
            widthClass='w-18'
            onChange={(v) =>
              updateBase(
                name,
                v === undefined
                  ? undefined
                  : { input_cny: b?.input_cny ?? defaultIn, output_cny: v }
              )
            }
          />
        </div>
        <Button
          type='button'
          size='sm'
          variant='ghost'
          className='h-6 w-fit px-1.5 text-[11px]'
          onClick={() => {
            setManualModels((prev) => ({ ...prev, [name]: false }))
            updateBase(name, undefined)
          }}
        >
          {t('Reset base price')}
        </Button>
      </div>
    )
  }

  return (
    <section
      aria-label={`#${ch.id} ${ch.name}`}
      className={cn(
        'bg-card overflow-hidden rounded-xl border shadow-xs transition-colors',
        props.isDirty && 'border-primary/50 ring-primary/15 ring-2'
      )}
    >
      <div className='bg-muted/15 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3'>
        <div className='flex min-w-0 flex-wrap items-center gap-2'>
          <h4 className='text-foreground text-sm font-semibold'>
            #{ch.id} · {rule.label?.trim() || ch.name}
          </h4>
          {rule.label?.trim() && rule.label.trim() !== ch.name && (
            <span className='text-muted-foreground text-xs'>({ch.name})</span>
          )}
          <Badge variant={ch.status === 1 ? 'secondary' : 'outline'}>
            {ch.status === 1 ? t('Enabled') : t('Disabled')}
          </Badge>
          {(ch.member_channels?.length ?? 1) > 1 && (
            <Badge variant='secondary' className='gap-1 text-[11px] font-normal'>
              <Layers className='size-3' />
              {t('{{count}} upstream channels', {
                count: ch.member_channels?.length ?? 1,
              })}
            </Badge>
          )}
          <span className='text-muted-foreground text-xs'>
            {t('{{count}} models', { count: visibleModels.length })}
          </span>
          <Badge variant='outline' className='text-[11px] font-normal'>
            {t('{{matched}} user groups · Page {{page}} / {{pages}}', {
              matched: matchedGroups.length,
              page: currentPage,
              pages: totalPages,
            })}
          </Badge>
          {(rule.allowed_groups?.length ?? 0) > 0 && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='h-6 gap-1 px-2 text-[11px]'
              onClick={() => patchRule({ allowed_groups: undefined })}
            >
              <Unlock className='size-3' />
              {t('Open to all user groups')}
            </Button>
          )}
          {props.isDirty && (
            <Badge variant='default'>{t('Unsaved changes')}</Badge>
          )}
        </div>

        <div className='flex flex-wrap items-center gap-2'>
          {selectableUpstreamOptions.length > 0 && (
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    type='button'
                    variant='outline'
                    size='sm'
                    className='h-8 gap-1.5 px-2.5 text-xs'
                  />
                }
              >
                <Layers className='size-3.5' />
                <span>
                  {t('Upstream channels')} ({currentMemberIds.length})
                </span>
              </PopoverTrigger>
              <PopoverContent align='end' className='w-80 space-y-2 p-3 text-xs'>
                <div className='space-y-0.5'>
                  <div className='text-foreground font-semibold'>
                    {t('Aggregate upstream channels into this passage')}
                  </div>
                  <p className='text-muted-foreground text-[11px] leading-4'>
                    {t(
                      'All upstream channels in this passage share the exact same customer passage name and unified user-group prices, with automatic load balancing and failover.'
                    )}
                  </p>
                </div>
                <div className='bg-muted/40 rounded-md border px-2 py-1.5 text-[11px]'>
                  <span className='text-muted-foreground'>
                    {t('Primary upstream')}:
                  </span>{' '}
                  <b className='text-foreground'>
                    #{ch.id} · {ch.name}
                  </b>
                </div>
                <MultiSelect
                  options={selectableUpstreamOptions}
                  selected={currentMemberIds
                    .filter((id) => id !== ch.id)
                    .map(String)}
                  placeholder={t('Select additional upstream channels...')}
                  onChange={(vals) => {
                    const extras = vals
                      .map((v) => Number(v))
                      .filter((n) => Number.isInteger(n) && n > 0 && n !== ch.id)
                    patchRule({
                      channel_ids:
                        extras.length > 0 ? [ch.id, ...extras] : undefined,
                    })
                  }}
                />
              </PopoverContent>
            </Popover>
          )}
          <label className='text-muted-foreground flex items-center gap-1.5 text-xs'>
            <span className='whitespace-nowrap'>
              {t('Public passage name')}
            </span>
            <Input
              aria-label={t('Public passage name')}
              className='h-8 w-40 text-xs'
              value={rule.label ?? ''}
              maxLength={40}
              placeholder={`${t('Passage')} #${ch.id}`}
              onChange={(e) => patchRule({ label: e.target.value })}
            />
          </label>
          {props.isDirty && (
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={props.isSaving}
              onClick={() => {
                setManualModels({})
                props.onResetChannel(ch.id)
              }}
            >
              {t('Cancel')}
            </Button>
          )}
          <Button
            type='button'
            size='sm'
            disabled={!props.isDirty || invalid || props.isSaving}
            onClick={() => props.onSaveChannel(ch.id)}
          >
            {t('Save changes')}
          </Button>
        </div>
      </div>

      {invalid && (
        <p
          role='alert'
          className='bg-destructive/10 text-destructive border-b px-4 py-2 text-xs font-medium'
        >
          {t('Invalid channel prices')}
        </p>
      )}

      {!allModels.length && (
        <p className='text-muted-foreground px-4 py-6 text-xs'>
          {t('No priced models on this channel.')}
        </p>
      )}
      {allModels.length > 0 && !visibleModels.length && (
        <p className='text-muted-foreground px-4 py-6 text-xs'>
          {t('No matching models in this channel.')}
        </p>
      )}
      {visibleModels.length > 0 && (
        <div className='w-full overflow-hidden'>
          <table className='w-full table-fixed border-collapse text-xs tabular-nums'>
            <colgroup>
              <col className='w-[15.5%]' />
              <col className='w-[18%]' />
              <col className='w-[11.5%]' />
              <col className='w-[13%]' />
              {pageSlotEntries.map((entry) => (
                <col key={`col-${entry.slotKey}`} className='w-[14%]' />
              ))}
            </colgroup>
            <thead>
              <tr className='bg-muted/25 border-b'>
                <th
                  colSpan={4}
                  scope='colgroup'
                  className='border-border border-r-2 px-3 py-2 text-left align-middle font-semibold'
                >
                  <span>{t('Passage & model base info')}</span>
                </th>
                <th
                  colSpan={GROUP_COLUMNS_PER_PAGE}
                  scope='colgroup'
                  className='px-2.5 py-1.5 text-left align-middle font-semibold'
                >
                  <div className='flex flex-wrap items-center justify-between gap-2'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <span>{t('Customer user group settings')}</span>
                      <span className='text-muted-foreground text-[11px] font-normal'>
                        {t('Row 1: Access & discount % · Row 2: Final price')}
                      </span>
                    </div>

                    <div className='flex flex-wrap items-center gap-1.5 font-normal'>
                      <div className='relative w-44'>
                        <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2' />
                        <Input
                          type='search'
                          aria-label={`#${ch.id} ${t('Auto-search user groups')}`}
                          value={effectiveSearch}
                          onChange={(e) => setEffectiveSearch(e.target.value)}
                          placeholder={t('Type to auto-match user groups...')}
                          className='bg-background h-7 pr-6 pl-7 text-xs'
                        />
                        {effectiveSearch && (
                          <button
                            type='button'
                            aria-label={t('Clear group search')}
                            onClick={() => setEffectiveSearch('')}
                            className='text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 -translate-y-1/2'
                          >
                            <X className='size-3.5' />
                          </button>
                        )}
                      </div>

                      <div className='bg-background inline-flex items-center gap-0.5 rounded-md border p-0.5'>
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          aria-label={`#${ch.id} ${t('Previous group page')}`}
                          disabled={currentPage <= 1}
                          onClick={() =>
                            setGroupPage((p) => Math.max(1, p - 1))
                          }
                          className='h-6 px-1.5 text-[11px]'
                        >
                          <ChevronLeft className='size-3.5' />
                        </Button>
                        {Array.from({ length: totalPages }, (_, idx) => {
                          const pNum = idx + 1
                          if (
                            totalPages > 7 &&
                            pNum !== 1 &&
                            pNum !== totalPages &&
                            Math.abs(pNum - currentPage) > 1
                          ) {
                            if (pNum === 2 || pNum === totalPages - 1) {
                              return (
                                <span
                                  key={pNum}
                                  className='text-muted-foreground px-1 text-[10px]'
                                >
                                  …
                                </span>
                              )
                            }
                            return null
                          }
                          return (
                            <Button
                              key={pNum}
                              type='button'
                              variant={
                                pNum === currentPage ? 'default' : 'ghost'
                              }
                              size='sm'
                              aria-label={`#${ch.id} ${t('Group page {{page}}', { page: pNum })}`}
                              onClick={() => setGroupPage(pNum)}
                              className='h-6 min-w-6 px-1.5 text-[11px]'
                            >
                              {pNum}
                            </Button>
                          )
                        })}
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          aria-label={`#${ch.id} ${t('Next group page')}`}
                          disabled={currentPage >= totalPages}
                          onClick={() =>
                            setGroupPage((p) => Math.min(totalPages, p + 1))
                          }
                          className='h-6 px-1.5 text-[11px]'
                        >
                          <ChevronRight className='size-3.5' />
                        </Button>
                      </div>

                      <Popover
                        open={addGroupOpen}
                        onOpenChange={(open) => {
                          setAddGroupOpen(open)
                          if (!open) setAddGroupQuery('')
                        }}
                      >
                        <PopoverTrigger
                          render={
                            <Button
                              type='button'
                              variant='outline'
                              size='sm'
                              aria-label={`#${ch.id} ${t('Add user group')}`}
                              className='bg-background h-7 gap-1 px-2 text-xs'
                            />
                          }
                        >
                          <Plus className='size-3.5' />
                          <span>{t('Add user group')}</span>
                          {addableGroups.length > 0 && (
                            <span className='text-muted-foreground text-[10px]'>
                              ({addableGroups.length})
                            </span>
                          )}
                        </PopoverTrigger>
                        <PopoverContent
                          align='end'
                          className='w-72 gap-2 p-2.5 text-xs'
                        >
                          <div className='flex items-center justify-between gap-2'>
                            <span className='text-foreground font-semibold'>
                              {t('Add user group to passage')}
                            </span>
                            {addableGroups.length > 1 && (
                              <button
                                type='button'
                                onClick={handleAddAllGroupsToPassage}
                                className='text-primary text-[11px] hover:underline'
                              >
                                {t('Add all ({{count}})', {
                                  count: addableGroups.length,
                                })}
                              </button>
                            )}
                          </div>

                          {addableGroups.length > 0 && (
                            <Input
                              type='search'
                              aria-label={`#${ch.id} ${t('Search user groups...')}`}
                              value={addGroupQuery}
                              onChange={(e) => setAddGroupQuery(e.target.value)}
                              placeholder={t('Search user groups...')}
                              className='h-7 text-xs'
                            />
                          )}

                          <div className='max-h-52 space-y-0.5 overflow-y-auto'>
                            {addableGroups.length === 0 && (
                              <p className='text-muted-foreground py-3 text-center text-[11px]'>
                                {t('All existing user groups are already added')}
                              </p>
                            )}
                            {addableGroups.length > 0 &&
                              filteredAddableGroups.length === 0 && (
                                <p className='text-muted-foreground py-3 text-center text-[11px]'>
                                  {t('No matching user groups')}
                                </p>
                              )}
                            {filteredAddableGroups.map((g) => {
                              const gRatePct = fmtRate(
                                (ch.groups[g] ?? 1) * 100
                              )
                              return (
                                <button
                                  key={g}
                                  type='button'
                                  onClick={() => handleAddGroupToPassage(g)}
                                  className='hover:bg-muted flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors'
                                >
                                  <span className='truncate font-medium'>
                                    {g === 'default'
                                      ? `${t('Default group')} (default)`
                                      : g}
                                  </span>
                                  <span className='text-muted-foreground flex shrink-0 items-center gap-1 text-[11px]'>
                                    <span>{gRatePct}%</span>
                                    <Plus className='text-primary size-3.5' />
                                  </span>
                                </button>
                              )
                            })}
                          </div>

                          {props.onOpenCreateGroup && (
                            <div className='border-t pt-1.5'>
                              <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                className='h-7 w-full justify-start gap-1.5 px-2 text-xs'
                                onClick={() => {
                                  setAddGroupOpen(false)
                                  setAddGroupQuery('')
                                  props.onOpenCreateGroup?.(ch.id)
                                }}
                              >
                                <Plus className='size-3.5' />
                                {t('Create new user group...')}
                              </Button>
                            </div>
                          )}
                        </PopoverContent>
                      </Popover>
                    </div>
                  </div>
                </th>
              </tr>

              <tr className='bg-muted/15 border-b'>
                <th
                  scope='col'
                  className='overflow-hidden border-r px-3 py-2 text-left align-top font-semibold break-words'
                >
                  <div>{t('Model')}</div>
                  <div className='text-muted-foreground mt-0.5 text-[10px] font-normal'>
                    {t('Standard ID & upstream mapping')}
                  </div>
                </th>
                <th
                  scope='col'
                  className='overflow-hidden border-r px-3 py-2 text-left align-top font-semibold break-words'
                >
                  <div>{t('Passage supported specs')}</div>
                  <div className='text-muted-foreground mt-0.5 text-[10px] font-normal'>
                    {t('Resolutions & capability limits')}
                  </div>
                </th>
                <th
                  scope='col'
                  className='overflow-hidden border-r px-3 py-2 text-left align-top font-semibold break-words'
                >
                  <div>{t('List price (CNY)')}</div>
                  <div className='text-muted-foreground mt-0.5 text-[10px] font-normal'>
                    {t('Official base price')}
                  </div>
                </th>
                <th
                  scope='col'
                  className='border-border overflow-hidden border-r-2 px-3 py-2 text-left align-top font-semibold break-words'
                >
                  <div>{t('Channel base price')}</div>
                  <div className='text-muted-foreground mt-0.5 text-[10px] font-normal'>
                    {t('Model tariff (%)')}
                  </div>
                </th>
                {pageSlotEntries.map((entry) => {
                  const g = entry.group
                  if (g === null) {
                    return (
                      <th
                        key={`head-${entry.slotKey}`}
                        scope='col'
                        data-empty-group-slot='true'
                        className='text-muted-foreground/60 overflow-hidden border-r px-2.5 py-2 text-left align-top font-normal last:border-r-0'
                      >
                        <div className='truncate'>{t('Empty group slot')}</div>
                        <div className='mt-0.5 text-[11px]'>—</div>
                      </th>
                    )
                  }
                  const isDefault = g === 'default'
                  const gDefaultPct = fmtRate((ch.groups[g] ?? 1) * 100)
                  return (
                    <th
                      key={g}
                      scope='col'
                      className={cn(
                        'overflow-hidden border-r px-2.5 py-2 text-left align-top font-semibold last:border-r-0',
                        isDefault && 'bg-primary/[0.02]'
                      )}
                    >
                      <div className='flex items-center gap-1'>
                        <span className='truncate' title={g}>
                          {isDefault ? `${t('Default discount')} (default)` : g}
                        </span>
                      </div>
                      <div className='text-muted-foreground mt-0.5 truncate text-[10px] font-normal'>
                        {t('Default group rate')} {gDefaultPct}%
                      </div>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              <tr className='bg-muted/10 border-b border-dashed'>
                <td
                  rowSpan={2}
                  className='overflow-hidden border-r border-b-2 px-3 py-2.5 align-middle break-words'
                >
                  <div className='text-foreground font-semibold'>
                    {t('Whole-passage unified discount')}
                  </div>
                  <div className='text-muted-foreground mt-0.5 text-[10px]'>
                    {t('Blank inherits; model cells below override this row')}
                  </div>
                </td>
                <td
                  rowSpan={2}
                  className='text-muted-foreground border-r border-b-2 px-3 py-2.5 align-middle'
                >
                  —
                </td>
                <td
                  rowSpan={2}
                  className='text-muted-foreground border-r border-b-2 px-3 py-2.5 align-middle'
                >
                  —
                </td>
                <td
                  rowSpan={2}
                  className='border-border overflow-hidden border-r-2 border-b-2 px-3 py-2.5 align-middle'
                >
                  <div className='flex items-center gap-1'>
                    <SheetRateInput
                      label={t('Channel tariff (%)')}
                      value={
                        rule.default_scale === undefined
                          ? undefined
                          : Number(fmtRate(defaultScale * 100))
                      }
                      max={10000}
                      hint='100'
                      highlighted={rule.default_scale !== undefined}
                      widthClass='w-16 px-2'
                      onChange={(v) =>
                        patchRule({
                          default_scale: v === undefined ? undefined : v / 100,
                        })
                      }
                    />
                    <span className='text-muted-foreground'>%</span>
                  </div>
                </td>
                {pageSlotEntries.map((entry) => {
                  const g = entry.group
                  if (g === null) {
                    return (
                      <td
                        key={`ch-r1-${entry.slotKey}`}
                        data-empty-group-slot='true'
                        className='text-muted-foreground/50 border-r px-2.5 py-1.5 align-middle last:border-r-0'
                      >
                        —
                      </td>
                    )
                  }
                  const isDefault = g === 'default'
                  const isSoleAllowed = activeGroups.length <= 1
                  return (
                    <td
                      key={`${g}-ch-access`}
                      className={cn(
                        'overflow-hidden border-r px-2.5 py-1.5 align-middle last:border-r-0',
                        isDefault && 'bg-primary/[0.015]'
                      )}
                    >
                      <div className='flex items-center justify-between gap-1'>
                        <span className='text-muted-foreground truncate text-[11px]'>
                          {t('Open to this group')}
                        </span>
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          disabled={isSoleAllowed}
                          aria-label={`#${ch.id} ${g} ${t('Remove group from passage')}`}
                          onClick={() =>
                            props.onChangeRule(
                              ch.id,
                              toggleSingleGroupVisibilityOnRule(
                                rule,
                                orderedGroups,
                                g,
                                false
                              )
                            )
                          }
                          className='text-muted-foreground hover:bg-destructive/10 hover:text-destructive h-6 gap-0.5 px-1.5 text-[11px]'
                        >
                          <Trash2 className='size-3' />
                          <span>{t('Delete')}</span>
                        </Button>
                      </div>
                    </td>
                  )
                })}
              </tr>

              <tr className='bg-muted/10 border-b-2'>
                {pageSlotEntries.map((entry) => {
                  const g = entry.group
                  if (g === null) {
                    return (
                      <td
                        key={`ch-r2-${entry.slotKey}`}
                        data-empty-group-slot='true'
                        className='text-muted-foreground/50 border-r px-2.5 py-1.5 align-middle last:border-r-0'
                      >
                        —
                      </td>
                    )
                  }
                  const isDefault = g === 'default'
                  const chGroupVal = rule.group_ratios?.[g]
                  const gDefaultPct = fmtRate((ch.groups[g] ?? 1) * 100)
                  const effGroupPct = Number(
                    fmtRate((chGroupVal ?? ch.groups[g] ?? 1) * 100)
                  )
                  const gHint = describeDiscountPercent(effGroupPct, t)
                  return (
                    <td
                      key={`${g}-ch-rate`}
                      className={cn(
                        'overflow-hidden border-r px-2.5 py-1.5 align-middle last:border-r-0',
                        isDefault && 'bg-primary/[0.02]',
                        chGroupVal !== undefined && 'bg-primary/[0.08]',
                        gHint?.level === 'warning' && 'bg-amber-500/10'
                      )}
                    >
                      <div className='flex flex-wrap items-center gap-1'>
                        <SheetRateInput
                          label={`${g} ${t('Channel rate (%)')}`}
                          value={
                            chGroupVal === undefined
                              ? undefined
                              : Number(fmtRate(chGroupVal * 100))
                          }
                          max={1000}
                          hint={
                            isDefault
                              ? fmtRate(defaultScale * 100)
                              : gDefaultPct
                          }
                          highlighted={chGroupVal !== undefined}
                          widthClass='w-14 px-1.5'
                          onChange={(v) => updateChannelGroupRate(g, v)}
                        />
                        <span className='text-muted-foreground'>%</span>
                        {gHint && gHint.level !== 'normal' && (
                          <span
                            className={cn(
                              'rounded px-1 py-0.5 text-[10px] font-semibold whitespace-nowrap',
                              gHint.level === 'warning'
                                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                : 'bg-primary/15 text-primary'
                            )}
                          >
                            {gHint.badgeText}
                          </span>
                        )}
                      </div>
                      {gHint?.warningText && chGroupVal !== undefined && (
                        <div className='mt-1 text-[10px] leading-tight font-medium break-words text-amber-700 dark:text-amber-300'>
                          {gHint.warningText}
                        </div>
                      )}
                    </td>
                  )
                })}
              </tr>

              {visibleModels.map((m) => {
                const name = m.model_name
                const b = rule.bases?.[name]
                const modelScale = resolveTariffScale(rule, b)
                const vName = vendorName(m)
                const kindLabel = {
                  token: t('Input / output per 1M tokens'),
                  request: t('Per request'),
                  variable: t('Usage rules'),
                }[billingKind(m)]

                const mappedUpstream = ch.model_mapping?.[name]
                const candidateLevels = resolveCandidateResolutions(m)
                const cap = rule.capabilities?.[name]
                const selectedLevels = cap?.resolutions ?? candidateLevels

                return (
                  <Fragment key={name}>
                    <tr className='group hover:bg-muted/15 border-b border-dashed transition-colors'>
                      <td
                        rowSpan={2}
                        className='bg-card group-hover:bg-muted/25 overflow-hidden border-r border-b-2 px-3 py-2.5 align-middle'
                      >
                        <div className='text-foreground font-semibold break-words'>
                          {name}
                        </div>
                        <div className='text-muted-foreground mt-0.5 text-[10px] break-words'>
                          {vName ? `${vName} · ${kindLabel}` : kindLabel}
                        </div>
                        {mappedUpstream && mappedUpstream !== name && (
                          <div className='mt-1'>
                            <Badge
                              variant='outline'
                              className='max-w-full truncate font-mono text-[10px] font-normal'
                              title={mappedUpstream}
                            >
                              {t('Upstream')}: {mappedUpstream}
                            </Badge>
                          </div>
                        )}
                      </td>

                      <td
                        rowSpan={2}
                        className='overflow-hidden border-r border-b-2 px-3 py-2.5 align-middle'
                      >
                        <div className='flex min-w-0 flex-col gap-1.5'>
                          {candidateLevels.length > 0 && (
                            <div className='flex flex-wrap gap-1'>
                              {candidateLevels.map((lvl) => {
                                const enabled = selectedLevels.some(
                                  (s) => s.toUpperCase() === lvl.toUpperCase()
                                )
                                return (
                                  <button
                                    key={lvl}
                                    type='button'
                                    aria-pressed={enabled}
                                    onClick={() => {
                                      const baseList =
                                        cap?.resolutions &&
                                        cap.resolutions.length > 0
                                          ? cap.resolutions
                                          : candidateLevels
                                      const nextLevels = enabled
                                        ? baseList.filter(
                                            (s) =>
                                              s.toUpperCase() !==
                                              lvl.toUpperCase()
                                          )
                                        : [...baseList, lvl]
                                      if (nextLevels.length === 0) return
                                      const allSelected =
                                        nextLevels.length ===
                                          candidateLevels.length &&
                                        candidateLevels.every((c) =>
                                          nextLevels.some(
                                            (n) =>
                                              n.toUpperCase() ===
                                              c.toUpperCase()
                                          )
                                        )
                                      updateCapability(name, (prev) => ({
                                        ...prev,
                                        resolutions: allSelected
                                          ? undefined
                                          : nextLevels,
                                      }))
                                    }}
                                    className={cn(
                                      'rounded border px-1 py-0.5 text-[10px] font-medium transition-colors',
                                      enabled
                                        ? 'border-primary/40 bg-primary/10 text-primary'
                                        : 'border-border bg-muted/30 text-muted-foreground line-through opacity-70'
                                    )}
                                  >
                                    {lvl}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                          <Input
                            aria-label={`${name} ${t('Passage capability note')}`}
                            className='h-6 w-full min-w-0 px-1.5 text-[10px]'
                            maxLength={200}
                            value={cap?.note ?? ''}
                            placeholder={t(
                              'Spec note (e.g. MP4 fixed ratio only)'
                            )}
                            onChange={(e) =>
                              updateCapability(name, (prev) => ({
                                ...prev,
                                note: e.target.value,
                              }))
                            }
                          />
                          {(() => {
                            const hasExtraSpecs =
                              Boolean(cap?.formats?.length) ||
                              Boolean(cap?.ratios?.length) ||
                              Boolean(cap?.duration?.trim())
                            const showSpecs =
                              hasExtraSpecs || Boolean(expandedModelSpecs[name])
                            if (!showSpecs) {
                              return (
                                <button
                                  type='button'
                                  className='text-muted-foreground hover:text-primary w-fit truncate text-left text-[10px] underline-offset-2 hover:underline'
                                  onClick={() =>
                                    setExpandedModelSpecs((prev) => ({
                                      ...prev,
                                      [name]: true,
                                    }))
                                  }
                                >
                                  {t('Formats / ratios / duration...')}
                                </button>
                              )
                            }
                            const candidateFormats = resolveCandidateFormats(m)
                            const selectedFormats =
                              cap?.formats ?? candidateFormats
                            return (
                              <div className='bg-muted/25 space-y-1 rounded border p-1.5'>
                                <div className='flex flex-wrap items-center gap-1'>
                                  {candidateFormats.map((fmtItem) => {
                                    const fmtOn = selectedFormats.some(
                                      (f) =>
                                        f.toUpperCase() ===
                                        fmtItem.toUpperCase()
                                    )
                                    return (
                                      <button
                                        key={fmtItem}
                                        type='button'
                                        aria-pressed={fmtOn}
                                        onClick={() => {
                                          const baseFmts =
                                            cap?.formats &&
                                            cap.formats.length > 0
                                              ? cap.formats
                                              : candidateFormats
                                          const nextFmts = fmtOn
                                            ? baseFmts.filter(
                                                (f) =>
                                                  f.toUpperCase() !==
                                                  fmtItem.toUpperCase()
                                              )
                                            : [...baseFmts, fmtItem]
                                          if (nextFmts.length === 0) return
                                          const allFmt =
                                            nextFmts.length ===
                                              candidateFormats.length &&
                                            candidateFormats.every((cf) =>
                                              nextFmts.some(
                                                (nf) =>
                                                  nf.toUpperCase() ===
                                                  cf.toUpperCase()
                                              )
                                            )
                                          updateCapability(name, (prev) => ({
                                            ...prev,
                                            formats: allFmt
                                              ? undefined
                                              : nextFmts,
                                          }))
                                        }}
                                        className={cn(
                                          'rounded border px-1 py-0.5 text-[10px] font-medium',
                                          fmtOn
                                            ? 'border-primary/40 bg-primary/10 text-primary'
                                            : 'border-border bg-muted/40 text-muted-foreground line-through opacity-70'
                                        )}
                                      >
                                        {fmtItem}
                                      </button>
                                    )
                                  })}
                                </div>
                                <div className='flex items-center gap-1'>
                                  <Input
                                    aria-label={`${name} ${t('Supported duration range')}`}
                                    className='h-6 min-w-0 flex-1 px-1.5 text-[10px]'
                                    maxLength={40}
                                    value={cap?.duration ?? ''}
                                    placeholder={t('Duration (e.g. 5-15s)')}
                                    onChange={(e) =>
                                      updateCapability(name, (prev) => ({
                                        ...prev,
                                        duration: e.target.value,
                                      }))
                                    }
                                  />
                                  <Input
                                    aria-label={`${name} ${t('Supported aspect ratios')}`}
                                    className='h-6 min-w-0 flex-1 px-1.5 text-[10px]'
                                    value={cap?.ratios?.join(', ') ?? ''}
                                    placeholder={t('Ratios (e.g. 16:9, 9:16)')}
                                    onChange={(e) => {
                                      const parts = e.target.value
                                        .split(/[,/、]+/)
                                        .map((s) => s.trim())
                                        .filter(Boolean)
                                      updateCapability(name, (prev) => ({
                                        ...prev,
                                        ratios:
                                          parts.length > 0 ? parts : undefined,
                                      }))
                                    }}
                                  />
                                </div>
                              </div>
                            )
                          })()}
                          {(() => {
                            const modelWhitelist =
                              rule.model_allowed_groups?.[name] ?? []
                            const showPicker =
                              modelWhitelist.length > 0 ||
                              Boolean(expandedModelAccess[name])
                            if (!showPicker) {
                              return (
                                <button
                                  type='button'
                                  className='text-muted-foreground hover:text-primary w-fit truncate text-left text-[10px] underline-offset-2 hover:underline'
                                  onClick={() =>
                                    setExpandedModelAccess((prev) => ({
                                      ...prev,
                                      [name]: true,
                                    }))
                                  }
                                >
                                  {t('Restrict model visible groups...')}
                                </button>
                              )
                            }
                            return (
                              <div className='space-y-1 pt-0.5'>
                                <div className='flex items-center justify-between gap-1'>
                                  <span className='text-muted-foreground truncate text-[10px] font-medium'>
                                    {t('Model visible groups')}:
                                  </span>
                                  <button
                                    type='button'
                                    className='text-muted-foreground hover:text-foreground shrink-0 text-[10px]'
                                    onClick={() => {
                                      props.onChangeRule(
                                        ch.id,
                                        setModelExclusiveGroupsOnRule(
                                          rule,
                                          name,
                                          undefined
                                        )
                                      )
                                      setExpandedModelAccess((prev) => ({
                                        ...prev,
                                        [name]: false,
                                      }))
                                    }}
                                  >
                                    {t('Follow passage')}
                                  </button>
                                </div>
                                <MultiSelect
                                  options={groupSelectOptions}
                                  selected={modelWhitelist}
                                  maxVisibleChips={2}
                                  placeholder={t('Follow passage')}
                                  onChange={(values) =>
                                    props.onChangeRule(
                                      ch.id,
                                      setModelExclusiveGroupsOnRule(
                                        rule,
                                        name,
                                        values
                                      )
                                    )
                                  }
                                />
                              </div>
                            )
                          })()}
                        </div>
                      </td>

                      <td
                        rowSpan={2}
                        className='text-muted-foreground overflow-hidden border-r border-b-2 px-3 py-2.5 align-middle break-words'
                      >
                        <ModelPricePreview
                          model={m}
                          exchange={props.exchange}
                          stage='list'
                          group={primaryGroup}
                          expandable
                        />
                      </td>

                      <td
                        rowSpan={2}
                        className='border-border overflow-hidden border-r-2 border-b-2 px-3 py-2.5 align-middle break-words'
                      >
                        <div className='text-foreground mb-1 font-semibold'>
                          <ModelPricePreview
                            model={m}
                            base={b}
                            scale={modelScale}
                            exchange={props.exchange}
                            stage='channel'
                            group={primaryGroup}
                            expandable
                          />
                        </div>
                        {renderChannelPriceEditor(m)}
                      </td>

                      {pageSlotEntries.map((entry) => {
                        const g = entry.group
                        if (g === null) {
                          return (
                            <td
                              key={`m-r1-${name}-${entry.slotKey}`}
                              data-empty-group-slot='true'
                              className='bg-muted/10 text-muted-foreground/50 border-r px-2.5 py-1.5 align-middle last:border-r-0'
                            >
                              —
                            </td>
                          )
                        }
                        const isDefault = g === 'default'
                        const modelAllowed = isGroupModelAllowedOnRule(
                          g,
                          name,
                          rule
                        )
                        const resolved = resolveGroupRate(ch, rule, g, name)
                        const isModelOverride = resolved.source === 'model'
                        const effPct = Number(fmtRate(resolved.rate * 100))
                        const cellHint = describeDiscountPercent(effPct, t)

                        let row1Content = (
                          <>
                            <div className='flex items-center justify-between gap-1'>
                              <div className='flex min-w-0 items-center gap-1'>
                                <SheetRateInput
                                  label={`${name} ${g} ${t('Model rate (%)')}`}
                                  value={
                                    isModelOverride
                                      ? Number(fmtRate(resolved.rate * 100))
                                      : undefined
                                  }
                                  max={1000}
                                  hint={fmtRate(resolved.inherited * 100)}
                                  highlighted={isModelOverride}
                                  widthClass='w-14 px-1.5'
                                  onChange={(v) =>
                                    updateModelGroupRate(g, name, v)
                                  }
                                />
                                <span className='text-muted-foreground'>%</span>
                                {cellHint && cellHint.level !== 'normal' && (
                                  <span
                                    className={cn(
                                      'truncate rounded px-1 py-0.5 text-[10px] font-semibold',
                                      cellHint.level === 'warning'
                                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                        : 'bg-primary/15 text-primary'
                                    )}
                                  >
                                    {cellHint.badgeText}
                                  </span>
                                )}
                              </div>
                              <Button
                                type='button'
                                variant='ghost'
                                size='sm'
                                title={t('Remove model for this group')}
                                aria-label={`${name} ${g} ${t('Remove model for this group')}`}
                                onClick={() =>
                                  props.onChangeRule(
                                    ch.id,
                                    toggleGroupModelAccessOnRule(
                                      rule,
                                      g,
                                      name,
                                      false
                                    )
                                  )
                                }
                                className='text-muted-foreground hover:bg-destructive/10 hover:text-destructive h-6 shrink-0 px-1.5 text-[11px]'
                              >
                                <Trash2 className='size-3' />
                              </Button>
                            </div>
                            {cellHint?.warningText && isModelOverride && (
                              <div className='mt-1 text-[10px] leading-tight font-medium break-words text-amber-700 dark:text-amber-300'>
                                {cellHint.warningText}
                              </div>
                            )}
                          </>
                        )
                        if (!modelAllowed) {
                          row1Content = (
                            <div className='flex items-center justify-between gap-1'>
                              <Badge
                                variant='outline'
                                className='truncate px-1 text-[10px] font-normal'
                              >
                                {t('Removed')}
                              </Badge>
                              <Button
                                type='button'
                                variant='outline'
                                size='sm'
                                aria-label={`${name} ${g} ${t('Restore model for this group')}`}
                                onClick={() =>
                                  props.onChangeRule(
                                    ch.id,
                                    toggleGroupModelAccessOnRule(
                                      rule,
                                      g,
                                      name,
                                      true
                                    )
                                  )
                                }
                                className='h-6 shrink-0 gap-0.5 px-1.5 text-[11px]'
                              >
                                <RotateCcw className='size-3' />
                                <span>{t('Restore')}</span>
                              </Button>
                            </div>
                          )
                        }

                        return (
                          <td
                            key={`${g}-r1`}
                            className={cn(
                              'overflow-hidden border-r px-2.5 py-1.5 align-middle last:border-r-0',
                              isDefault && 'bg-primary/[0.02]',
                              !modelAllowed && 'bg-muted/25 opacity-70',
                              modelAllowed &&
                                isModelOverride &&
                                'bg-primary/[0.08]',
                              modelAllowed &&
                                cellHint?.level === 'warning' &&
                                'bg-amber-500/10'
                            )}
                          >
                            {row1Content}
                          </td>
                        )
                      })}
                    </tr>

                    <tr className='bg-muted/10 border-b-2 transition-colors last:border-b-0'>
                      {pageSlotEntries.map((entry) => {
                        const g = entry.group
                        if (g === null) {
                          return (
                            <td
                              key={`m-r2-${name}-${entry.slotKey}`}
                              data-empty-group-slot='true'
                              className='bg-muted/10 text-muted-foreground/50 border-r px-2.5 py-1.5 align-middle last:border-r-0'
                            >
                              —
                            </td>
                          )
                        }
                        const isDefault = g === 'default'
                        const modelAllowed = isGroupModelAllowedOnRule(
                          g,
                          name,
                          rule
                        )
                        const resolved = resolveGroupRate(ch, rule, g, name)
                        const isDiscounted = resolved.rate < 1

                        return (
                          <td
                            key={`${g}-r2`}
                            className={cn(
                              'overflow-hidden border-r px-2.5 py-1.5 align-middle break-words last:border-r-0',
                              isDefault && 'bg-primary/[0.035]',
                              !modelAllowed && 'bg-muted/25 opacity-60',
                              modelAllowed &&
                                isDiscounted &&
                                'bg-primary/[0.045]'
                            )}
                          >
                            {!modelAllowed ? (
                              <span className='text-muted-foreground text-[11px]'>
                                —
                              </span>
                            ) : (
                              <div className='flex flex-wrap items-baseline justify-between gap-1 text-xs leading-snug'>
                                <span className='text-muted-foreground shrink-0 text-[10px]'>
                                  {t('Payable')}
                                </span>
                                <span
                                  className={cn(
                                    'min-w-0 break-words',
                                    isDiscounted
                                      ? 'text-primary font-semibold'
                                      : 'text-foreground font-medium'
                                  )}
                                >
                                  <ModelPricePreview
                                    model={m}
                                    base={b}
                                    scale={modelScale}
                                    groupRate={resolved.rate}
                                    exchange={props.exchange}
                                    stage='final'
                                    group={g}
                                  />
                                </span>
                              </div>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
})
