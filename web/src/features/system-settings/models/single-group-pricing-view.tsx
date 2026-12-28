import { Fragment, memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { Switch } from '@/components/ui/switch'
import { mediaFormat } from '@/features/chaoxinyun/formats'
import { billingKind } from '@/features/pricing/lib/estimate'
import type { PricingModel } from '@/features/pricing/types'
import { cn } from '@/lib/utils'

import type { ChannelPricingChannel, ChannelPricingRule } from '../api'
import {
  fmtRate,
  isChannelRuleInvalid,
  isGroupAllowedOnRule,
  isGroupModelAllowedOnRule,
  resolveGroupRate,
  toggleGroupModelAccessOnRule,
  toggleSingleGroupVisibilityOnRule,
} from './channel-pricing-helpers'
import { ModelPricePreview, SheetRateInput } from './channel-pricing-sheet'
import { describeDiscountPercent } from './discount-reference'

export type SingleGroupPricingViewProps = {
  channels: ChannelPricingChannel[]
  allGroups: string[]
  defaultRates: Record<string, number>
  selectedGroup: string
  onSelectGroup: (group: string) => void
  ruleMap: Map<number, ChannelPricingRule>
  drafts: Record<number, ChannelPricingRule>
  exchange: number
  vendorMap: Map<number, string>
  modelFilter: string
  isSaving: boolean
  onChangeRule: (channelId: number, next: ChannelPricingRule) => void
  onPersistGroupTransform?: (
    channelId: number,
    transform: (base: ChannelPricingRule) => ChannelPricingRule
  ) => void
  onResetChannel: (channelId: number) => void
  onSaveChannel: (channelId: number) => void
}

export const SingleGroupPricingView = memo(function SingleGroupPricingView(
  props: SingleGroupPricingViewProps
) {
  const { t } = useTranslation()
  const activeGroup = props.allGroups.includes(props.selectedGroup)
    ? props.selectedGroup
    : (props.allGroups[0] ?? 'default')

  const groupDefaultRatio = props.defaultRates[activeGroup] ?? 1
  const groupDefaultPct = Number(fmtRate(groupDefaultRatio * 100))
  const groupDefaultHint = describeDiscountPercent(groupDefaultPct, t)

  const groupOptions = useMemo(
    () =>
      props.allGroups.map((g) => {
        const pct = fmtRate((props.defaultRates[g] ?? 1) * 100)
        return {
          value: g,
          label: g === 'default' ? `${t('Default group')} (default)` : g,
          description: `${t('Default group rate')} ${pct}%`,
        }
      }),
    [props.allGroups, props.defaultRates, t]
  )

  const keyword = props.modelFilter.trim().toLowerCase()

  const summary = useMemo(() => {
    let accessiblePassages = 0
    let accessibleModels = 0
    let totalModels = 0
    let customOverrides = 0
    for (const ch of props.channels) {
      const rule = props.drafts[ch.id] ??
        props.ruleMap.get(ch.id) ?? { channel_id: ch.id }
      if (isGroupAllowedOnRule(activeGroup, rule)) accessiblePassages += 1
      for (const m of ch.models ?? []) {
        totalModels += 1
        if (isGroupModelAllowedOnRule(activeGroup, m.model_name, rule)) {
          accessibleModels += 1
        }
      }
      if (rule.group_ratios?.[activeGroup] !== undefined) customOverrides += 1
      customOverrides += Object.keys(
        rule.group_model_ratios?.[activeGroup] ?? {}
      ).length
    }
    return { accessiblePassages, accessibleModels, totalModels, customOverrides }
  }, [props.channels, props.drafts, props.ruleMap, activeGroup])

  const updateChannelGroupRate = (
    ch: ChannelPricingChannel,
    rule: ChannelPricingRule,
    pct?: number
  ) => {
    const next = { ...rule.group_ratios }
    if (pct === undefined) delete next[activeGroup]
    else next[activeGroup] = pct / 100
    props.onChangeRule(ch.id, {
      ...rule,
      group_ratios: next,
      channel_id: ch.id,
    })
  }

  const updateModelGroupRate = (
    ch: ChannelPricingChannel,
    rule: ChannelPricingRule,
    modelName: string,
    pct?: number
  ) => {
    const currentGroupMap = { ...rule.group_model_ratios?.[activeGroup] }
    if (pct === undefined) delete currentGroupMap[modelName]
    else currentGroupMap[modelName] = pct / 100
    const nextAll = { ...rule.group_model_ratios }
    if (Object.keys(currentGroupMap).length > 0) {
      nextAll[activeGroup] = currentGroupMap
    } else {
      delete nextAll[activeGroup]
    }
    props.onChangeRule(ch.id, {
      ...rule,
      group_model_ratios: nextAll,
      channel_id: ch.id,
    })
  }

  const resolveSpecsText = (m: PricingModel, rule: ChannelPricingRule) => {
    const cap = rule.capabilities?.[m.model_name]
    const schemaEnum = m.billing_usage_schema?.resolution?.enum
    const fmtLevels = mediaFormat(m.model_name)?.levels
    let resolutions: string[] = []
    if (cap?.resolutions) {
      resolutions = cap.resolutions
    } else if (schemaEnum && schemaEnum.length > 0) {
      resolutions = schemaEnum
    } else if (fmtLevels) {
      resolutions = [...fmtLevels]
    }
    return {
      resolutions,
      note: cap?.note?.trim() ?? '',
    }
  }

  return (
    <section
      aria-label={t('Single customer group pricing view')}
      className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
    >
      <div className='bg-muted/35 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3'>
        <div className='flex flex-wrap items-center gap-2.5'>
          <span className='text-foreground text-xs font-semibold'>
            {t('Target customer group')}:
          </span>
          <div className='w-64'>
            <ComboboxInput
              aria-label={t('Select customer group to configure')}
              options={groupOptions}
              value={activeGroup}
              onValueChange={props.onSelectGroup}
              placeholder={t('Search customer user group...')}
              emptyText={t('No matching user groups')}
              className='h-8 text-xs'
            />
          </div>
          <Badge variant='secondary' className='text-xs'>
            {t('Default group rate')}: {groupDefaultPct}%
            {groupDefaultHint ? ` (${groupDefaultHint.badgeText})` : ''}
          </Badge>
          <Badge variant='outline' className='text-xs font-normal'>
            {t('Accessible passages: {{allowed}} / {{total}}', {
              allowed: summary.accessiblePassages,
              total: props.channels.length,
            })}
          </Badge>
          <Badge variant='outline' className='text-xs font-normal'>
            {t('Accessible models: {{allowed}} / {{total}}', {
              allowed: summary.accessibleModels,
              total: summary.totalModels,
            })}
          </Badge>
          {summary.customOverrides > 0 && (
            <Badge variant='default' className='text-xs'>
              {t('{{count}} custom overrides', {
                count: summary.customOverrides,
              })}
            </Badge>
          )}
        </div>
        <p className='text-muted-foreground text-xs'>
          {t(
            'Priority for this group: Single-model discount > Whole-passage discount > Group default rate (never multiplied twice).'
          )}
        </p>
      </div>

      <div className='relative max-h-[72vh] w-full overflow-auto'>
        <table className='w-full min-w-[920px] border-collapse text-[13px] tabular-nums'>
          <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_2px_6px_-1px_rgba(15,23,42,0.08)] dark:bg-slate-900'>
            <tr className='border-b-2 border-slate-300 bg-slate-100 dark:border-slate-700 dark:bg-slate-900'>
              <th
                scope='col'
                className='sticky left-0 z-30 min-w-52 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'
              >
                {t('Passage & model')}
              </th>
              <th
                scope='col'
                className='min-w-40 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
              >
                {t('Passage supported specs')}
              </th>
              <th
                scope='col'
                className='min-w-36 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
              >
                {t('Passage base price (official)')}
              </th>
              <th
                scope='col'
                className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'
              >
                {t('Effective discount source')}
              </th>
              <th
                scope='col'
                className='min-w-60 px-3 py-2.5 text-left font-semibold whitespace-nowrap'
              >
                {t('Discount (%) & customer final price (CNY)')}
              </th>
            </tr>
          </thead>
          <tbody>
            {props.channels.map((ch) => {
              const draft = props.drafts[ch.id]
              const rule = draft ??
                props.ruleMap.get(ch.id) ?? { channel_id: ch.id }
              const isDirty = !!draft
              const invalid = isChannelRuleInvalid(rule)
              const allowed = isGroupAllowedOnRule(activeGroup, rule)
              const allowedGroupCount = rule.closed_all_groups
                ? 0
                : (rule.allowed_groups?.length ?? 0)

              const chGroupVal = rule.group_ratios?.[activeGroup]
              const effPassagePct = Number(
                fmtRate((chGroupVal ?? groupDefaultRatio) * 100)
              )
              const passageHint = describeDiscountPercent(effPassagePct, t)

              const models = (ch.models ?? []).filter((m) => {
                if (!keyword) return true
                const vName =
                  m.vendor_name ||
                  (m.vendor_id ? props.vendorMap.get(m.vendor_id) : '') ||
                  ''
                return (
                  m.model_name.toLowerCase().includes(keyword) ||
                  vName.toLowerCase().includes(keyword)
                )
              })

              if (!models.length && keyword) return null

              const publicTitle = rule.label?.trim()
                ? `#${ch.id} · ${rule.label.trim()}`
                : `#${ch.id} · ${ch.name}`

              return (
                <Fragment key={ch.id}>
                  <tr
                    className={cn(
                      'bg-muted/15 border-y-2',
                      !allowed && 'opacity-65'
                    )}
                  >
                    <td colSpan={3} className='border-r px-3 py-2 align-middle'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <span className='text-foreground text-xs font-semibold'>
                          {publicTitle}
                        </span>
                        {rule.label?.trim() &&
                          rule.label.trim() !== ch.name && (
                            <span className='text-muted-foreground text-[11px]'>
                              ({ch.name})
                            </span>
                          )}
                        {(ch.member_channels?.length ?? 1) > 1 && (
                          <Badge
                            variant='secondary'
                            className='text-[10px] font-normal'
                          >
                            {t('{{count}} upstream channels', {
                              count: ch.member_channels?.length ?? 1,
                            })}
                          </Badge>
                        )}
                        <Badge
                          variant={
                            allowedGroupCount > 0 ? 'secondary' : 'outline'
                          }
                          className='text-[10px] font-normal'
                        >
                          {allowedGroupCount > 0
                            ? t('Whitelist ({{count}})', {
                                count: allowedGroupCount,
                              })
                            : t('Closed to all user groups')}
                        </Badge>
                        {isDirty && (
                          <Badge variant='default' className='text-[10px]'>
                            {t('Unsaved changes')}
                          </Badge>
                        )}
                      </div>
                    </td>

                    <td className='border-r px-3 py-2 align-middle'>
                      <div className='flex items-center gap-2'>
                        <Switch
                          size='sm'
                          checked={allowed}
                          disabled={props.isSaving}
                          aria-label={`#${ch.id} ${activeGroup} ${t('Allow access to this passage')}`}
                          onCheckedChange={(checked) => {
                            const transform = (base: ChannelPricingRule) =>
                              toggleSingleGroupVisibilityOnRule(
                                base,
                                props.allGroups,
                                activeGroup,
                                checked
                              )
                            if (props.onPersistGroupTransform) {
                              props.onPersistGroupTransform(ch.id, transform)
                            } else {
                              props.onChangeRule(ch.id, transform(rule))
                            }
                          }}
                        />
                        <span
                          className={cn(
                            'text-xs font-medium',
                            allowed ? 'text-foreground' : 'text-muted-foreground'
                          )}
                        >
                          {allowed
                            ? t('Visible to this group')
                            : t('Hidden from this group')}
                        </span>
                      </div>
                    </td>

                    <td className='px-3 py-2 align-middle'>
                      <div className='flex flex-wrap items-center justify-between gap-2'>
                        <div className='flex items-center gap-1.5'>
                          <span className='text-muted-foreground text-[11px] whitespace-nowrap'>
                            {t('Whole-passage unified discount')}:
                          </span>
                          <SheetRateInput
                            label={`#${ch.id} ${activeGroup} ${t('Channel rate (%)')}`}
                            value={
                              chGroupVal === undefined
                                ? undefined
                                : Number(fmtRate(chGroupVal * 100))
                            }
                            max={1000}
                            hint={String(groupDefaultPct)}
                            highlighted={chGroupVal !== undefined}
                            onChange={(v) =>
                              updateChannelGroupRate(ch, rule, v)
                            }
                          />
                          <span className='text-muted-foreground'>%</span>
                          {passageHint && passageHint.level !== 'normal' && (
                            <span
                              className={cn(
                                'rounded px-1 py-0.5 text-[10px] font-semibold whitespace-nowrap',
                                passageHint.level === 'warning'
                                  ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                  : 'bg-primary/15 text-primary'
                              )}
                            >
                              {passageHint.badgeText}
                            </span>
                          )}
                        </div>
                        {isDirty && (
                          <div className='flex items-center gap-1.5'>
                            <Button
                              type='button'
                              variant='outline'
                              size='sm'
                              className='h-6 px-2 text-[11px]'
                              disabled={props.isSaving}
                              onClick={() => props.onResetChannel(ch.id)}
                            >
                              {t('Cancel')}
                            </Button>
                            <Button
                              type='button'
                              size='sm'
                              className='h-6 px-2 text-[11px]'
                              disabled={invalid || props.isSaving}
                              onClick={() => props.onSaveChannel(ch.id)}
                            >
                              {t('Save changes')}
                            </Button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>

                  {models.map((m, modelIdx) => {
                    const name = m.model_name
                    const modelAllowed = isGroupModelAllowedOnRule(
                      activeGroup,
                      name,
                      rule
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
                    const isInheritedDiscount =
                      !isModelOverride && resolved.rate < 1
                    const effPct = Number(fmtRate(resolved.rate * 100))
                    const cellHint = describeDiscountPercent(effPct, t)
                    const specs = resolveSpecsText(m, rule)
                    const mappedUpstream = ch.model_mapping?.[name]
                    const isOddRow = modelIdx % 2 === 1

                    let sourceLabel = t('Inherits passage default ({{pct}}%)', {
                      pct: fmtRate(resolved.rate * 100),
                    })
                    if (resolved.source === 'model') {
                      sourceLabel = t('Single-model custom rate')
                    } else if (resolved.source === 'channel') {
                      sourceLabel = t('Inherits passage discount ({{pct}}%)', {
                        pct: fmtRate(resolved.rate * 100),
                      })
                    } else if (resolved.source === 'group') {
                      sourceLabel = t('Inherits group default ({{pct}}%)', {
                        pct: fmtRate(resolved.rate * 100),
                      })
                    }

                    let accessStatusLabel = t('Closed for this group')
                    if (!allowed) {
                      accessStatusLabel = t('Hidden from this group')
                    } else if (modelAllowed) {
                      accessStatusLabel = t('Open to this group')
                    }

                    return (
                      <tr
                        key={`${ch.id}-${name}`}
                        className={cn(
                          'group border-b transition-colors hover:bg-blue-50/40 dark:hover:bg-slate-800/50',
                          isOddRow
                            ? 'bg-slate-50/70 dark:bg-slate-900/40'
                            : 'bg-white dark:bg-slate-950',
                          !modelAllowed && 'opacity-55',
                          modelAllowed &&
                            isInheritedDiscount &&
                            'bg-emerald-50/45 dark:bg-emerald-950/20',
                          modelAllowed &&
                            isModelOverride &&
                            'bg-blue-50/85 dark:bg-blue-950/35',
                          modelAllowed &&
                            cellHint?.level === 'warning' &&
                            'bg-amber-50/85 dark:bg-amber-950/35'
                        )}
                      >
                        <td
                          className={cn(
                            'sticky left-0 z-10 border-r px-3 py-2.5 align-top shadow-[2px_0_4px_-2px_rgba(15,23,42,0.1)] group-hover:bg-blue-50 dark:group-hover:bg-slate-800',
                            isOddRow
                              ? 'bg-slate-50 dark:bg-slate-900'
                              : 'bg-white dark:bg-slate-950',
                            modelAllowed &&
                              isModelOverride &&
                              'shadow-[inset_3px_0_0_var(--primary),2px_0_4px_-2px_rgba(15,23,42,0.1)]'
                          )}
                        >
                          <div className='mb-0.5 flex items-center gap-1.5'>
                            <span className='bg-muted text-muted-foreground inline-flex h-4.5 min-w-6 items-center justify-center rounded px-1 font-mono text-[10px] font-semibold'>
                              #{String(modelIdx + 1).padStart(2, '0')}
                            </span>
                            <span className='text-foreground font-semibold break-all'>
                              {name}
                            </span>
                          </div>
                          <div className='text-muted-foreground mt-0.5 text-[11px]'>
                            {
                              {
                                token: t('Input / output per 1M tokens'),
                                request: t('Per request'),
                                variable: t('Usage rules'),
                              }[billingKind(m)]
                            }
                          </div>
                          {mappedUpstream && mappedUpstream !== name && (
                            <div className='mt-1'>
                              <Badge
                                variant='outline'
                                className='font-mono text-[10px] font-normal'
                              >
                                {t('Upstream')}: {mappedUpstream}
                              </Badge>
                            </div>
                          )}
                        </td>

                        <td className='border-r px-3 py-2.5 align-top'>
                          <div className='flex flex-wrap gap-1'>
                            {specs.resolutions.map((lvl) => (
                              <Badge
                                key={lvl}
                                variant='outline'
                                className='px-1.5 py-0 text-[10px] font-normal'
                              >
                                {lvl}
                              </Badge>
                            ))}
                          </div>
                          {specs.note && (
                            <div className='text-muted-foreground mt-1 text-[11px]'>
                              {specs.note}
                            </div>
                          )}
                        </td>

                        <td className='border-r px-3 py-2.5 align-top'>
                          <div className='text-foreground font-medium'>
                            <ModelPricePreview
                              model={m}
                              exchange={props.exchange}
                              stage='list'
                              group={activeGroup}
                              expandable
                              enabledResolutions={specs.resolutions}
                              showSurcharges
                            />
                          </div>
                        </td>

                        <td className='border-r px-3 py-2.5 align-top'>
                          <div className='flex flex-col gap-1.5'>
                            <div className='flex items-center gap-2'>
                              <Switch
                                size='sm'
                                checked={modelAllowed}
                                disabled={!allowed}
                                aria-label={`#${ch.id} ${name} ${activeGroup} ${t('Allow model for this group')}`}
                                onCheckedChange={(checked) =>
                                  props.onChangeRule(
                                    ch.id,
                                    toggleGroupModelAccessOnRule(
                                      rule,
                                      activeGroup,
                                      name,
                                      checked
                                    )
                                  )
                                }
                              />
                              <span
                                className={cn(
                                  'text-xs font-medium',
                                  modelAllowed
                                    ? 'text-foreground'
                                    : 'text-muted-foreground'
                                )}
                              >
                                {accessStatusLabel}
                              </span>
                            </div>
                            {modelAllowed && (
                              <Badge
                                variant={isModelOverride ? 'default' : 'outline'}
                                className='w-fit text-[11px] font-normal'
                              >
                                {sourceLabel}
                              </Badge>
                            )}
                          </div>
                        </td>

                        <td className='px-3 py-2.5 align-top'>
                          {!modelAllowed ? (
                            <span className='text-muted-foreground text-xs'>
                              {t(
                                'Not open to this customer group on this passage'
                              )}
                            </span>
                          ) : (
                            <>
                              <div className='flex flex-wrap items-center gap-2'>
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
                                    onChange={(v) =>
                                      updateModelGroupRate(ch, rule, name, v)
                                    }
                                  />
                                  <span className='text-muted-foreground'>
                                    %
                                  </span>
                                </div>
                                {cellHint && cellHint.level !== 'normal' && (
                                  <span
                                    className={cn(
                                      'rounded px-1 py-0.5 text-[10px] font-semibold whitespace-nowrap',
                                      cellHint.level === 'warning'
                                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                        : 'bg-primary/15 text-primary'
                                    )}
                                  >
                                    {cellHint.badgeText}
                                  </span>
                                )}
                                <span className='text-muted-foreground'>→</span>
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
                                    exchange={props.exchange}
                                    stage='final'
                                    group={activeGroup}
                                    enabledResolutions={specs.resolutions}
                                  />
                                </span>
                              </div>
                              {cellHint?.warningText && isModelOverride && (
                                <div className='mt-1 text-[10px] font-medium text-amber-700 dark:text-amber-300'>
                                  {cellHint.warningText}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
})
