import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Columns3,
  Info,
  Layers,
  Plus,
  Search,
  Table2,
  UserCheck,
  X,
} from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select'
import { hasOperation } from '@/lib/admin-permissions'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  getChannelPricing,
  getSystemOptions,
  saveChannelPricing,
  type ChannelPricingChannel,
  type ChannelPricingData,
  type ChannelPricingRule,
} from '../api'
import { getOptionValue } from '../hooks/use-system-options'
import { safeJsonParse } from '../utils/json-parser'
import {
  buildPassageChannels,
  classifyUpstreamRemark,
  collectAllWorkbookGroups,
  findDuplicatePassageLabels,
  fmtRate,
  isChannelRuleInvalid,
  openAllGroupsOnRule,
  resolveRuleMemberIds,
  sanitizeRuleForChannel,
  summarizeChannelRuleDiffs,
  toggleSingleGroupVisibilityOnRule,
} from './channel-pricing-helpers'
import { UpstreamPricingSheet } from './channel-pricing-sheet'
import { GroupModelDiscountsDialog } from './group-model-discounts-dialog'
import { QuickCreateGroupDialog } from './simple-group-manager-card'
import { SingleGroupPricingView } from './single-group-pricing-view'
import { requireServerSuccess } from '@/lib/server-error-message'

export function ChannelPricingCard() {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['channel-pricing'],
    queryFn: getChannelPricing,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })

  if (query.isError) {
    return <Button onClick={() => void query.refetch()}>{t('Retry')}</Button>
  }
  if (!query.data) return <p>{t('Loading...')}</p>
  if (!query.data.channels.length) return <p>{t('No channels')}</p>

  return <ChannelPricingWorkbook data={query.data} />
}

function ChannelPricingWorkbook(props: { data: ChannelPricingData }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const data = props.data

  const [viewMode, setViewMode] = useState<'passage' | 'group'>('passage')
  const [selectedFocusGroup, setSelectedFocusGroup] = useState('default')
  const [selectedChannelId, setSelectedChannelId] = useState<number | 'all'>(
    'all'
  )
  const [showDisabled, setShowDisabled] = useState(false)
  const [showDetailMatrices, setShowDetailMatrices] = useState(true)
  const [overviewCollapsed, setOverviewCollapsed] = useState(true)
  const [expandedChannelIds, setExpandedChannelIds] = useState<
    Record<number, boolean>
  >({})
  const [onlyDiscountedGroups, setOnlyDiscountedGroups] = useState(false)
  const [modelFilter, setModelFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [filterVersion, setFilterVersion] = useState(0)
  const updateGroupFilter = useCallback((val: string) => {
    setGroupFilter(val)
    setFilterVersion((v) => v + 1)
  }, [])
  const [drafts, setDrafts] = useState<Record<number, ChannelPricingRule>>({})
  const groupPersistQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingServerStateRef = useRef<{
    revision: string | null
    rules: Map<number, ChannelPricingRule>
  }>({
    revision: null,
    rules: new Map(),
  })
  const [confirmTarget, setConfirmTarget] = useState<number | 'all' | null>(
    null
  )
  const [createGroupOpen, setCreateGroupOpen] = useState(false)
  const [createTargetChannelId, setCreateTargetChannelId] = useState<
    number | null
  >(null)
  const [allModelsDialogGroup, setAllModelsDialogGroup] = useState<
    string | null
  >(null)
  const currentUser = useAuthStore((s) => s.auth.user)
  const canManageGroups = hasOperation(currentUser, 'groups')

  const groupsOptQuery = useQuery({
    queryKey: ['operation-options', 'groups'],
    queryFn: async () => requireServerSuccess(await getSystemOptions('groups')),
    enabled: canManageGroups && allModelsDialogGroup !== null,
    refetchOnWindowFocus: false,
  })

  const restrictedGroups = useMemo(() => {
    const raw = getOptionValue(groupsOptQuery.data?.data, {
      RestrictedGroups: '[]',
    }).RestrictedGroups
    return safeJsonParse<string[]>(raw, { fallback: [], silent: true })
  }, [groupsOptQuery.data?.data])

  const vendorMap = useMemo(
    () => new Map(data.vendors?.map((v) => [v.id, v.name])),
    [data.vendors]
  )

  const ruleMap = useMemo(() => {
    const map = new Map<number, ChannelPricingRule>()
    for (const r of data.rules) {
      map.set(r.channel_id, r)
    }
    return map
  }, [data.rules])

  const { passages: passageChannels, secondaryToPrimary } = useMemo(
    () => buildPassageChannels(data.channels, data.rules, drafts),
    [data.channels, data.rules, drafts]
  )

  const duplicateLabelMap = useMemo(
    () => findDuplicatePassageLabels(passageChannels, ruleMap, drafts),
    [passageChannels, ruleMap, drafts]
  )

  const inspectionAlerts = useMemo(() => {
    const alerts: Array<{
      key: string
      channelId: number
      level: 'critical' | 'warning' | 'notice'
      title: string
      detail: string
    }> = []
    const reportedDupPairs = new Set<string>()
    for (const ch of passageChannels) {
      if (ch.status !== 1) continue
      const publicName =
        (drafts[ch.id]?.label ?? ruleMap.get(ch.id)?.label)?.trim() || ch.name
      const dupPeers = duplicateLabelMap.get(ch.id) ?? []
      if (dupPeers.length > 0) {
        const pairKey = [ch.id, ...dupPeers].sort((a, b) => a - b).join('-')
        if (!reportedDupPairs.has(pairKey)) {
          reportedDupPairs.add(pairKey)
          alerts.push({
            key: `dup-${pairKey}`,
            channelId: ch.id,
            level: 'warning',
            title: `#${[ch.id, ...dupPeers].join(' / #')} · ${publicName}`,
            detail: t(
              'Multiple enabled passages share the exact same public passage name. Differentiate them so customers can distinguish passages when binding API keys.'
            ),
          })
        }
      }
      for (const m of ch.member_channels ?? [ch]) {
        if (m.status !== 1 || !m.remark?.trim()) continue
        const remarkLevel = classifyUpstreamRemark(m.remark)
        if (remarkLevel === 'critical' || remarkLevel === 'notice') {
          alerts.push({
            key: `rem-${ch.id}-${m.id}`,
            channelId: ch.id,
            level: remarkLevel === 'critical' ? 'critical' : 'notice',
            title: `#${m.id} ${m.name} (${publicName})`,
            detail: m.remark.trim(),
          })
        }
      }
    }
    return alerts
  }, [passageChannels, drafts, ruleMap, duplicateLabelMap, t])

  const effectiveRules = useMemo(
    () =>
      passageChannels.map(
        (ch) => drafts[ch.id] ?? ruleMap.get(ch.id) ?? { channel_id: ch.id }
      ),
    [passageChannels, drafts, ruleMap]
  )

  const { groups: allWorkbookGroups, defaultRates: allGroupDefaultRates } =
    useMemo(
      () => collectAllWorkbookGroups(passageChannels, effectiveRules),
      [passageChannels, effectiveRules]
    )

  const hasEnabledChannels = passageChannels.some((c) => c.status === 1)
  const disabledCount = passageChannels.filter((c) => c.status !== 1).length

  const tabChannels = useMemo(
    () =>
      passageChannels.filter(
        (c) => showDisabled || !hasEnabledChannels || c.status === 1
      ),
    [passageChannels, showDisabled, hasEnabledChannels]
  )

  const activeChannelId =
    selectedChannelId !== 'all' &&
    tabChannels.some((c) => c.id === selectedChannelId)
      ? selectedChannelId
      : 'all'

  const displayedChannels = useMemo(() => {
    const base =
      activeChannelId === 'all'
        ? tabChannels
        : tabChannels.filter((c) => c.id === activeChannelId)

    const kw = modelFilter.trim().toLowerCase()
    if (!kw || activeChannelId !== 'all') return base

    return base.filter((ch) =>
      (ch.models ?? []).some((m) => {
        const vName =
          m.vendor_name || (m.vendor_id ? vendorMap.get(m.vendor_id) : '') || ''
        return (
          m.model_name.toLowerCase().includes(kw) ||
          vName.toLowerCase().includes(kw)
        )
      })
    )
  }, [tabChannels, activeChannelId, modelFilter, vendorMap])

  const dirtyChannelIds = Object.keys(drafts).map(Number)
  const hasAnyInvalidDraft = dirtyChannelIds.some((id) =>
    isChannelRuleInvalid(drafts[id])
  )

  const areAllDisplayedExpanded =
    !overviewCollapsed &&
    displayedChannels.every((ch) => Boolean(expandedChannelIds[ch.id]))

  const handleToggleExpandAll = useCallback(() => {
    if (areAllDisplayedExpanded) {
      setOverviewCollapsed(true)
      setExpandedChannelIds({})
      return
    }
    setOverviewCollapsed(false)
    const next: Record<number, boolean> = {}
    for (const ch of displayedChannels) {
      next[ch.id] = true
    }
    setExpandedChannelIds((prev) => ({ ...prev, ...next }))
  }, [areAllDisplayedExpanded, displayedChannels])

  const handleToggleSingleChannel = useCallback((channelId: number) => {
    setExpandedChannelIds((prev) => ({
      ...prev,
      [channelId]: !prev[channelId],
    }))
  }, [])

  const handleChangeRule = useCallback(
    (channelId: number, next: ChannelPricingRule) => {
      setDrafts((prev) => ({ ...prev, [channelId]: next }))
    },
    []
  )

  const handleResetChannel = useCallback((channelId: number) => {
    setDrafts((prev) => {
      const next = { ...prev }
      delete next[channelId]
      return next
    })
  }, [])

  const handleRequestSave = useCallback((channelId: number) => {
    setConfirmTarget(channelId)
  }, [])

  const channelById = useMemo(() => {
    const map = new Map<number, ChannelPricingChannel>()
    for (const ch of data.channels) map.set(ch.id, ch)
    for (const p of passageChannels) map.set(p.id, p)
    return map
  }, [data.channels, passageChannels])

  const handlePersistGroupTransform = useCallback(
    (
      channelId: number,
      transform: (base: ChannelPricingRule) => ChannelPricingRule
    ) => {
      const ch = channelById.get(channelId)
      const latestData =
        client.getQueryData<ChannelPricingData>(['channel-pricing']) ?? data
      const serverBase =
        pendingServerStateRef.current.rules.get(channelId) ??
        latestData.rules.find((r) => r.channel_id === channelId) ?? {
          channel_id: channelId,
        }
      const nextServerRule = transform(serverBase)
      pendingServerStateRef.current.rules.set(channelId, nextServerRule)

      setDrafts((prev) => {
        const currentDraft = prev[channelId] ?? serverBase
        return {
          ...prev,
          [channelId]: transform(currentDraft),
        }
      })

      if (!ch) return
      groupPersistQueueRef.current = groupPersistQueueRef.current
        .then(async () => {
          const freshData =
            client.getQueryData<ChannelPricingData>(['channel-pricing']) ?? data
          const rev =
            pendingServerStateRef.current.revision ?? freshData.revision
          const cleanRule = sanitizeRuleForChannel(nextServerRule, ch)
          await saveChannelPricing(cleanRule, rev)
          const latest = await client.fetchQuery({
            queryKey: ['channel-pricing'],
            queryFn: getChannelPricing,
            staleTime: 0,
          })
          pendingServerStateRef.current.revision = latest.revision
          const persistedFromServer = latest?.rules?.find(
            (r) => r.channel_id === channelId
          ) ?? { channel_id: channelId }

          if (
            pendingServerStateRef.current.rules.get(channelId) ===
            nextServerRule
          ) {
            pendingServerStateRef.current.rules.delete(channelId)
            setDrafts((prev) => {
              const currentDraft = prev[channelId]
              if (!currentDraft) return prev
              const cleanDraft = sanitizeRuleForChannel(currentDraft, ch)
              const cleanPersisted = sanitizeRuleForChannel(
                persistedFromServer,
                ch
              )
              if (
                JSON.stringify(cleanDraft) === JSON.stringify(cleanPersisted)
              ) {
                const copy = { ...prev }
                delete copy[channelId]
                return copy
              }
              return prev
            })
          }
          await client.invalidateQueries({ queryKey: ['pricing'] })
        })
        .catch(() => {
          pendingServerStateRef.current.revision = null
          pendingServerStateRef.current.rules.delete(channelId)
          void client.invalidateQueries({ queryKey: ['channel-pricing'] })
          toast.error(t('Check prices or reload to get the latest changes.'))
        })
    },
    [channelById, client, data, t]
  )

  const saveMutation = useMutation({
    mutationFn: async (target: number | 'all') => {
      await groupPersistQueueRef.current
      const ids = target === 'all' ? dirtyChannelIds : [target]
      const freshData =
        client.getQueryData<ChannelPricingData>(['channel-pricing']) ?? data
      let currentRevision =
        pendingServerStateRef.current.revision ?? freshData.revision
      const savedIds: number[] = []
      for (const id of ids) {
        const draft = drafts[id]
        const ch = channelById.get(id)
        if (!draft || !ch) continue
        const cleanRule = sanitizeRuleForChannel(draft, ch)
        await saveChannelPricing(cleanRule, currentRevision)
        savedIds.push(id)
        const latest = await client.fetchQuery({
          queryKey: ['channel-pricing'],
          queryFn: getChannelPricing,
          staleTime: 0,
        })
        currentRevision = latest?.revision ?? currentRevision
        pendingServerStateRef.current.revision = currentRevision
      }
      return savedIds
    },
    onSuccess: async (savedIds) => {
      await client.invalidateQueries({ queryKey: ['pricing'] })
      setDrafts((prev) => {
        const next = { ...prev }
        for (const id of savedIds) delete next[id]
        return next
      })
      setConfirmTarget(null)
      toast.success(t('Channel pricing saved'))
    },
    onError: () => {
      setConfirmTarget(null)
      void client.invalidateQueries({ queryKey: ['channel-pricing'] })
      toast.error(t('Check prices or reload to get the latest changes.'))
    },
  })

  const confirmChannel =
    typeof confirmTarget === 'number'
      ? channelById.get(confirmTarget)
      : undefined
  const confirmTitle = confirmChannel
    ? `${t('Save changes')} · #${confirmChannel.id} ${confirmChannel.name}`
    : `${t('Save changes')} (${dirtyChannelIds.length})`

  const confirmDiffItems = useMemo(() => {
    if (confirmTarget === null) return []
    const ids = confirmTarget === 'all' ? dirtyChannelIds : [confirmTarget]
    return ids.flatMap((id) => {
      const ch = channelById.get(id)
      const draft = drafts[id]
      if (!ch || !draft) return []
      return summarizeChannelRuleDiffs(ch, ruleMap.get(id), draft)
    })
  }, [confirmTarget, dirtyChannelIds, channelById, drafts, ruleMap])

  const hasLowPriceDiff = confirmDiffItems.some((item) => item.lowPriceWarning)

  return (
    <div className='flex min-w-0 flex-col gap-4 pb-8 text-[13px]'>
      <div className='bg-muted/30 flex shrink-0 flex-col gap-3 rounded-xl border p-4'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <div
              role='group'
              aria-label={t('Pricing view mode')}
              className='bg-background inline-flex items-center rounded-lg border p-0.5'
            >
              <Button
                type='button'
                size='sm'
                variant={viewMode === 'passage' ? 'default' : 'ghost'}
                className='h-7 gap-1.5 px-2.5 text-xs'
                onClick={() => setViewMode('passage')}
              >
                <Columns3 data-icon='inline-start' />
                {t('By passage (matrix view)')}
              </Button>
              <Button
                type='button'
                size='sm'
                variant={viewMode === 'group' ? 'default' : 'ghost'}
                className='h-7 gap-1.5 px-2.5 text-xs'
                onClick={() => setViewMode('group')}
              >
                <UserCheck data-icon='inline-start' />
                {t('By single customer group')}
              </Button>
            </div>
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='h-8 gap-1.5 px-2.5 text-xs'
              onClick={() => setAllModelsDialogGroup(selectedFocusGroup)}
            >
              <Layers data-icon='inline-start' />
              {t('All-model discount details')}
            </Button>
            {viewMode === 'passage' && displayedChannels.length > 0 && (
              <Button
                type='button'
                size='sm'
                variant='outline'
                className='h-8 gap-1 px-2.5 text-xs'
                onClick={handleToggleExpandAll}
              >
                {areAllDisplayedExpanded ? (
                  <>
                    <ChevronUp className='size-3.5' />
                    <span>{t('Collapse all')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className='size-3.5' />
                    <span>{t('Expand all')}</span>
                  </>
                )}
              </Button>
            )}
            <p className='text-muted-foreground text-[13px] leading-5'>
              {t(
                'Each passage can group multiple upstream channels under one unified discount price. User-group discounts directly override the default tier off the official base price (never multiplied twice).'
              )}
            </p>
          </div>
          {dirtyChannelIds.length > 0 &&
            (dirtyChannelIds.length > 1 || viewMode === 'group') && (
              <div className='flex items-center gap-2'>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={saveMutation.isPending}
                  onClick={() => setDrafts({})}
                >
                  {t('Reset all changes')}
                </Button>
                <Button
                  type='button'
                  size='sm'
                  disabled={hasAnyInvalidDraft || saveMutation.isPending}
                  onClick={() => setConfirmTarget('all')}
                >
                  {t('Save all tables ({{count}})', {
                    count: dirtyChannelIds.length,
                  })}
                </Button>
              </div>
            )}
        </div>

        <div className='flex flex-wrap items-center gap-2'>
          <Input
            className='h-8 max-w-56 text-xs'
            placeholder={t('Search models')}
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
          />
          {viewMode === 'passage' && (
            <>
              <div className='relative w-64'>
                <Search className='text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2' />
                <Input
                  type='search'
                  aria-label={t('Auto-search user groups')}
                  className='h-8 pr-7 pl-8 text-xs'
                  placeholder={t('Type to auto-match user groups...')}
                  value={groupFilter}
                  onChange={(e) => updateGroupFilter(e.target.value)}
                />
                {groupFilter && (
                  <button
                    type='button'
                    aria-label={t('Clear group search')}
                    onClick={() => updateGroupFilter('')}
                    className='text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2'
                  >
                    <X className='size-3.5' />
                  </button>
                )}
              </div>
              <Button
                type='button'
                size='sm'
                variant={onlyDiscountedGroups ? 'default' : 'outline'}
                className='h-8 text-xs'
                onClick={() => {
                  setOnlyDiscountedGroups((prev) => !prev)
                  setFilterVersion((v) => v + 1)
                }}
              >
                {onlyDiscountedGroups
                  ? t('Showing discounted groups')
                  : t('Only show discounted groups')}
              </Button>
            </>
          )}
          {canManageGroups && (
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='h-8 text-xs'
              onClick={() => {
                setCreateTargetChannelId(null)
                setCreateGroupOpen(true)
              }}
            >
              <Plus data-icon='inline-start' />
              {t('Create customer user group')}
            </Button>
          )}
          {hasEnabledChannels && disabledCount > 0 && (
            <Button
              type='button'
              size='sm'
              variant={showDisabled ? 'secondary' : 'ghost'}
              className='h-8 text-xs'
              onClick={() => setShowDisabled((prev) => !prev)}
            >
              {t('Show disabled channels ({{count}})', {
                count: disabledCount,
              })}
            </Button>
          )}
        </div>

        {tabChannels.length > 1 && (
          <div
            role='tablist'
            aria-label={t('Upstream channel')}
            className='flex flex-wrap items-center gap-1.5 pt-0.5'
          >
            <Button
              type='button'
              role='tab'
              aria-selected={activeChannelId === 'all'}
              size='sm'
              variant={activeChannelId === 'all' ? 'default' : 'outline'}
              className='h-7 px-2.5 text-xs'
              onClick={() => setSelectedChannelId('all')}
            >
              {t('All upstream tables ({{count}})', {
                count: tabChannels.length,
              })}
            </Button>
            {tabChannels.map((ch) => {
              const dirty = !!drafts[ch.id]
              const selected = activeChannelId === ch.id
              const hasAlert =
                (duplicateLabelMap.get(ch.id)?.length ?? 0) > 0 ||
                (ch.member_channels ?? [ch]).some(
                  (m) =>
                    m.status === 1 &&
                    classifyUpstreamRemark(m.remark) === 'critical'
                )
              return (
                <Button
                  key={ch.id}
                  type='button'
                  role='tab'
                  aria-selected={selected}
                  size='sm'
                  variant={selected ? 'default' : 'outline'}
                  className='h-7 gap-1.5 px-2.5 text-xs'
                  onClick={() => {
                    setSelectedChannelId(ch.id)
                    setExpandedChannelIds((prev) => ({
                      ...prev,
                      [ch.id]: true,
                    }))
                  }}
                >
                  {hasAlert && (
                    <AlertTriangle
                      className={cn(
                        'size-3.5 shrink-0',
                        selected ? 'text-amber-200' : 'text-amber-500'
                      )}
                    />
                  )}
                  <span>
                    #{ch.id} ·{' '}
                    {(drafts[ch.id]?.label ?? ruleMap.get(ch.id)?.label)?.trim() ||
                      ch.name}
                  </span>
                  {(ch.member_channels?.length ?? 1) > 1 && (
                    <Badge
                      variant='secondary'
                      className='h-5 px-1.5 text-xs font-normal'
                    >
                      {t('{{count}} upstreams', {
                        count: ch.member_channels?.length ?? 1,
                      })}
                    </Badge>
                  )}
                  <span className='opacity-80'>
                    ({ch.models?.length ?? 0})
                  </span>
                  {dirty && (
                    <Badge
                      variant={selected ? 'secondary' : 'default'}
                      className='h-5 px-1.5 text-xs'
                    >
                      *
                    </Badge>
                  )}
                </Button>
              )
            })}
          </div>
        )}
      </div>

      {inspectionAlerts.length > 0 && (
        <div
          data-testid='upstream-inspection-banner'
          className='bg-card flex shrink-0 flex-col gap-2 rounded-xl border border-amber-500/35 p-3.5 shadow-xs'
        >
          <div className='flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300'>
            <AlertTriangle className='size-4 shrink-0' />
            <span>
              {t('Upstream & passage pricing inspection ({{count}})', {
                count: inspectionAlerts.length,
              })}
            </span>
          </div>
          <div className='grid gap-1.5'>
            {inspectionAlerts.map((alert) => (
              <div
                key={alert.key}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                  alert.level === 'critical' &&
                    'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200',
                  alert.level === 'warning' &&
                    'border-amber-500/25 bg-amber-500/[0.06] text-amber-900 dark:text-amber-200',
                  alert.level === 'notice' &&
                    'border-blue-500/25 bg-blue-500/[0.06] text-blue-900 dark:text-blue-200'
                )}
              >
                <div className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5'>
                  {alert.level === 'notice' ? (
                    <Info className='size-3.5 shrink-0' />
                  ) : (
                    <AlertTriangle className='size-3.5 shrink-0' />
                  )}
                  <b className='shrink-0'>{alert.title}:</b>
                  <span className='break-words'>{alert.detail}</span>
                </div>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  className='bg-background h-6 shrink-0 px-2 text-[11px]'
                  onClick={() => {
                    setSelectedChannelId(alert.channelId)
                    setShowDetailMatrices(true)
                    setExpandedChannelIds((prev) => ({
                      ...prev,
                      [alert.channelId]: true,
                    }))
                  }}
                >
                  {t('Locate passage')}
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!displayedChannels.length && (
        <p className='text-muted-foreground py-8 text-center text-xs'>
          {t('No matching models in this channel.')}
        </p>
      )}
      {displayedChannels.length > 0 && viewMode === 'group' && (
        <SingleGroupPricingView
          channels={displayedChannels}
          allGroups={allWorkbookGroups}
          defaultRates={allGroupDefaultRates}
          selectedGroup={selectedFocusGroup}
          onSelectGroup={setSelectedFocusGroup}
          ruleMap={ruleMap}
          drafts={drafts}
          exchange={data.exchange}
          vendorMap={vendorMap}
          modelFilter={modelFilter}
          isSaving={saveMutation.isPending}
          onChangeRule={handleChangeRule}
          onPersistGroupTransform={handlePersistGroupTransform}
          onResetChannel={handleResetChannel}
          onSaveChannel={handleRequestSave}
        />
      )}
      {displayedChannels.length > 0 && viewMode !== 'group' && (
        <PassageQuickOverviewTable
          passages={tabChannels}
          allRawChannels={data.channels}
          allGroups={allWorkbookGroups}
          secondaryToPrimary={secondaryToPrimary}
          duplicateLabelMap={duplicateLabelMap}
          ruleMap={ruleMap}
          drafts={drafts}
          activeChannelId={activeChannelId}
          showDetailMatrices={showDetailMatrices}
          collapsed={overviewCollapsed}
          isSaving={saveMutation.isPending}
          onToggleCollapsed={() => setOverviewCollapsed((prev) => !prev)}
          onToggleDetailMatrices={() => setShowDetailMatrices((prev) => !prev)}
          onSelectChannel={(id) => {
            setSelectedChannelId(id)
            if (id !== 'all') {
              setShowDetailMatrices(true)
              setExpandedChannelIds((prev) => ({
                ...prev,
                [id]: true,
              }))
            }
          }}
          onChangeRule={handleChangeRule}
          onPersistGroupTransform={handlePersistGroupTransform}
          onResetChannel={handleResetChannel}
          onSaveChannel={handleRequestSave}
        />
      )}
      {displayedChannels.length > 0 &&
        viewMode !== 'group' &&
        showDetailMatrices && (
          <div className='flex shrink-0 flex-col gap-5'>
          {displayedChannels.map((ch) => {
            const draft = drafts[ch.id]
            const baseRule = ruleMap.get(ch.id) ?? { channel_id: ch.id }
            const currentRule = draft ?? baseRule
            return (
              <UpstreamPricingSheet
                key={ch.id}
                channel={ch}
                allRawChannels={data.channels}
                secondaryToPrimary={secondaryToPrimary}
                duplicateLabelPeerIds={duplicateLabelMap.get(ch.id)}
                rule={currentRule}
                savedRule={baseRule}
                exchange={data.exchange}
                vendorMap={vendorMap}
                systemModels={data.system_models}
                modelFilter={modelFilter}
                groupFilter={groupFilter}
                filterVersion={filterVersion}
                onGroupFilterChange={updateGroupFilter}
                onlyDiscountedGroups={onlyDiscountedGroups}
                isDirty={!!draft}
                isSaving={saveMutation.isPending}
                collapsed={!expandedChannelIds[ch.id]}
                onToggleCollapsed={() => handleToggleSingleChannel(ch.id)}
                onChangeRule={handleChangeRule}
                onPersistGroupTransform={handlePersistGroupTransform}
                onResetChannel={handleResetChannel}
                onSaveChannel={handleRequestSave}
                onOpenCreateGroup={
                  canManageGroups
                    ? (channelId) => {
                        setCreateTargetChannelId(channelId)
                        setCreateGroupOpen(true)
                      }
                    : undefined
                }
              />
            )
          })}
          </div>
        )}

      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null)
        }}
        title={confirmTitle}
        desc={
          <div className='space-y-2.5 text-xs'>
            <p>
              {t(
                'Updated passage unit prices, visibility rules, supported specs, and user-group discounts take effect immediately after confirmation.'
              )}
            </p>
            {hasLowPriceDiff && (
              <div className='flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200'>
                <AlertTriangle className='mt-0.5 size-4 shrink-0' />
                <span>
                  {t(
                    'Low-price safety check: One or more items are set to Free (0%) or under 20% (below 2 zhe). If you meant 20% off (8 zhe), enter 80 instead of 8 or 0.8.'
                  )}
                </span>
              </div>
            )}
            {confirmDiffItems.length > 0 && (
              <ul className='bg-muted/40 max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2.5 tabular-nums'>
                {confirmDiffItems.map((d) => (
                  <li key={d.target} className='flex flex-wrap gap-1'>
                    <b className='text-foreground'>{d.target}:</b>
                    <span className='text-muted-foreground'>{d.before} →</span>
                    <span
                      className={
                        d.lowPriceWarning
                          ? 'font-semibold text-amber-700 dark:text-amber-300'
                          : 'text-primary font-semibold'
                      }
                    >
                      {d.after}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        }
        handleConfirm={() => {
          if (confirmTarget !== null) saveMutation.mutate(confirmTarget)
        }}
        isLoading={saveMutation.isPending}
      />

      <QuickCreateGroupDialog
        open={createGroupOpen}
        onOpenChange={(open) => {
          setCreateGroupOpen(open)
          if (!open) setCreateTargetChannelId(null)
        }}
        onCreated={(createdGroup) => {
          if (createTargetChannelId !== null) {
            const targetId = createTargetChannelId
            handlePersistGroupTransform(targetId, (base) =>
              toggleSingleGroupVisibilityOnRule(
                base,
                [...allWorkbookGroups, createdGroup],
                createdGroup,
                true
              )
            )
          }
          setCreateTargetChannelId(null)
          setOnlyDiscountedGroups(false)
          updateGroupFilter(createdGroup)
          setSelectedFocusGroup(createdGroup)
        }}
      />

      <GroupModelDiscountsDialog
        open={allModelsDialogGroup !== null}
        onOpenChange={(open) => {
          if (!open) setAllModelsDialogGroup(null)
        }}
        initialGroup={allModelsDialogGroup ?? selectedFocusGroup}
        allGroups={allWorkbookGroups}
        groupDefaultRates={allGroupDefaultRates}
        restrictedGroups={restrictedGroups}
        pricingData={data}
      />
    </div>
  )
}

function PassageQuickOverviewTable(props: {
  passages: ChannelPricingChannel[]
  allRawChannels: ChannelPricingChannel[]
  allGroups: string[]
  secondaryToPrimary: Map<number, number>
  duplicateLabelMap: Map<number, number[]>
  ruleMap: Map<number, ChannelPricingRule>
  drafts: Record<number, ChannelPricingRule>
  activeChannelId: number | 'all'
  showDetailMatrices: boolean
  collapsed: boolean
  isSaving: boolean
  onToggleCollapsed: () => void
  onToggleDetailMatrices: () => void
  onSelectChannel: (id: number | 'all') => void
  onChangeRule: (channelId: number, next: ChannelPricingRule) => void
  onPersistGroupTransform: (
    channelId: number,
    transform: (base: ChannelPricingRule) => ChannelPricingRule
  ) => void
  onResetChannel: (channelId: number) => void
  onSaveChannel: (channelId: number) => void
}) {
  const { t } = useTranslation()
  const primaryPassageIds = useMemo(
    () => new Set(props.passages.map((p) => p.id)),
    [props.passages]
  )

  return (
    <div
      data-testid='passage-quick-overview-table'
      data-collapsed={props.collapsed ? 'true' : 'false'}
      className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'
    >
      {props.collapsed ? (
        <div
          className='bg-muted/25 hover:bg-muted/45 flex h-11 cursor-pointer items-center justify-between gap-3 px-4 transition-colors'
          onClick={props.onToggleCollapsed}
        >
          <div className='flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap'>
            <Table2 className='text-primary size-4 shrink-0' />
            <h4 className='text-foreground truncate text-sm font-semibold'>
              {t('Passage quick overview table')} ({props.passages.length})
            </h4>
            <span className='text-muted-foreground hidden truncate text-xs md:inline'>
              {t(
                'Directly edit passage public names, bundled upstreams, and default discounts in one table.'
              )}
            </span>
          </div>
          <Button
            type='button'
            variant='outline'
            size='sm'
            aria-expanded={false}
            className='h-7 shrink-0 gap-1 px-2.5 text-xs'
            onClick={(e) => {
              e.stopPropagation()
              props.onToggleCollapsed()
            }}
          >
            <span>{t('Expand')}</span>
            <ChevronDown className='size-3.5' />
          </Button>
        </div>
      ) : (
        <>
          <div className='bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
            <div className='flex flex-wrap items-center gap-2'>
              <Table2 className='text-primary size-4' />
              <h4 className='text-foreground text-sm font-semibold'>
                {t('Passage quick overview table')} ({props.passages.length})
              </h4>
              <span className='text-muted-foreground text-xs'>
                {t(
                  'Directly edit passage public names, bundled upstreams, and default discounts in one table.'
                )}
              </span>
            </div>
            <div className='flex items-center gap-2'>
              {props.activeChannelId !== 'all' && (
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='h-8 px-2.5 text-xs'
                  onClick={() => props.onSelectChannel('all')}
                >
                  {t('Show all passages')}
                </Button>
              )}
              <Button
                type='button'
                variant='outline'
                size='sm'
                className='h-8 gap-1 px-3 text-xs'
                onClick={props.onToggleDetailMatrices}
              >
                {props.showDetailMatrices ? (
                  <ChevronUp className='size-3.5' />
                ) : (
                  <ChevronDown className='size-3.5' />
                )}
                {props.showDetailMatrices
                  ? t('Collapse model detail matrices')
                  : t('Expand model detail matrices')}
              </Button>
              <Button
                type='button'
                variant='outline'
                size='sm'
                aria-expanded
                className='h-8 gap-1 px-2.5 text-xs'
                onClick={props.onToggleCollapsed}
              >
                <span>{t('Collapse')}</span>
                <ChevronUp className='size-3.5' />
              </Button>
            </div>
          </div>

      <div className='relative max-h-[56vh] w-full overflow-auto'>
        <table className='w-full min-w-[880px] border-collapse text-[13px] tabular-nums'>
          <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
            <tr className='text-foreground border-b bg-slate-100 dark:bg-slate-900'>
              <th className='sticky left-0 z-30 w-24 border-r bg-slate-100 px-3 py-2.5 text-left font-semibold whitespace-nowrap dark:bg-slate-900'>
                {t('Passage ID')}
              </th>
              <th className='min-w-40 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                {t('Public passage name')}
              </th>
              <th className='min-w-48 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                {t('Bundled upstream providers')}
              </th>
              <th className='w-16 border-r px-2.5 py-2.5 text-center font-semibold whitespace-nowrap'>
                {t('Model count')}
              </th>
              <th className='min-w-56 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                {t('Default user group discount')}
              </th>
              <th className='min-w-40 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                {t('Group overrides & access')}
              </th>
              <th className='w-28 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                {t('Actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {props.passages.map((ch) => {
              const baseRule = props.ruleMap.get(ch.id) ?? { channel_id: ch.id }
              const draft = props.drafts[ch.id]
              const rule = draft ?? baseRule
              const isDirty = Boolean(draft)
              const isFocused = props.activeChannelId === ch.id
              const invalid = isChannelRuleInvalid(rule)
              const memberIds = resolveRuleMemberIds(rule, ch.id)
              const members = ch.member_channels ?? [
                { id: ch.id, name: ch.name, status: ch.status },
              ]
              const explicitDefaultRatio = rule.group_ratios?.default
              const fallbackDefaultRatio = ch.groups.default ?? 1
              const effectiveDefaultPct = Number(
                (
                  (explicitDefaultRatio ?? fallbackDefaultRatio) * 100
                ).toFixed(4)
              )
              const customGroupEntries = Object.entries(
                rule.group_ratios ?? {}
              ).filter(([g]) => g !== 'default')
              const allowedGroups = rule.closed_all_groups
                ? []
                : (rule.allowed_groups ?? [])
              const canOpenMoreGroups =
                props.allGroups.length > 0 &&
                allowedGroups.length < props.allGroups.length
              const availableToBundle = props.allRawChannels.filter(
                (cand) =>
                  cand.id !== ch.id &&
                  !memberIds.includes(cand.id) &&
                  !props.secondaryToPrimary.has(cand.id) &&
                  (!primaryPassageIds.has(cand.id) ||
                    !(props.drafts[cand.id]?.channel_ids?.length ||
                      props.ruleMap.get(cand.id)?.channel_ids?.length))
              )

              const patchRowRule = (patch: Partial<ChannelPricingRule>) => {
                props.onChangeRule(ch.id, {
                  ...rule,
                  ...patch,
                  channel_id: ch.id,
                })
              }

              const setDefaultPct = (pct?: number) => {
                const next = { ...rule.group_ratios }
                if (pct === undefined) delete next.default
                else next.default = pct / 100
                patchRowRule({ group_ratios: next })
              }

              const addBundledChannel = (targetId: number) => {
                if (!targetId || memberIds.includes(targetId)) return
                const nextExtras = [
                  ...memberIds.filter((id) => id !== ch.id),
                  targetId,
                ].sort((a, b) => a - b)
                patchRowRule({ channel_ids: [ch.id, ...nextExtras] })
              }

              const removeBundledChannel = (targetId: number) => {
                const nextExtras = memberIds.filter(
                  (id) => id !== ch.id && id !== targetId
                )
                patchRowRule({
                  channel_ids: nextExtras.length
                    ? [ch.id, ...nextExtras]
                    : undefined,
                })
              }

              return (
                <tr
                  key={ch.id}
                  className={cn(
                    'hover:bg-muted/20 border-b transition-colors last:border-b-0',
                    isFocused && 'bg-primary/[0.04]'
                  )}
                >
                  <td
                    className={cn(
                      'sticky left-0 z-10 border-r px-3 py-2.5 align-middle whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.08)]',
                      isFocused
                        ? 'bg-blue-50 dark:bg-slate-800'
                        : 'bg-white dark:bg-slate-950'
                    )}
                  >
                    <div className='flex items-center gap-1.5'>
                      <b className='text-foreground'>#{ch.id}</b>
                      {ch.status !== 1 && (
                        <Badge variant='outline' className='px-1.5 text-xs'>
                          {t('Disabled')}
                        </Badge>
                      )}
                    </div>
                  </td>

                  <td className='border-r px-3 py-2.5 align-middle'>
                    <Input
                      aria-label={t('Passage #{{id}} public name', {
                        id: ch.id,
                      })}
                      className={cn(
                        'h-8 w-full min-w-36 text-[13px]',
                        (props.duplicateLabelMap.get(ch.id)?.length ?? 0) > 0 &&
                          'border-amber-500 ring-1 ring-amber-500/30'
                      )}
                      placeholder={ch.name}
                      value={rule.label ?? ''}
                      onChange={(e) =>
                        patchRowRule({
                          label: e.target.value || undefined,
                        })
                      }
                    />
                    {(props.duplicateLabelMap.get(ch.id)?.length ?? 0) > 0 && (
                      <div className='mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-300'>
                        <AlertTriangle className='size-3 shrink-0' />
                        <span>
                          {t('Duplicate name with #{{ids}}', {
                            ids: props.duplicateLabelMap
                              .get(ch.id)
                              ?.join(', #'),
                          })}
                        </span>
                      </div>
                    )}
                  </td>

                  <td className='border-r px-3 py-2.5 align-middle'>
                    <div className='flex flex-col gap-1'>
                      <div className='flex flex-wrap items-center gap-1.5'>
                        {members.map((m) => (
                          <Badge
                            key={m.id}
                            variant={m.id === ch.id ? 'secondary' : 'outline'}
                            className='gap-1 px-2 py-0.5 text-xs font-normal'
                          >
                            <span>
                              #{m.id} {m.name}
                            </span>
                            {(m.priority ?? 0) !== 0 && (
                              <span className='text-muted-foreground font-mono text-[10px]'>
                                P{m.priority}
                              </span>
                            )}
                            {m.id !== ch.id && (
                              <button
                                type='button'
                                aria-label={t('Unbundle #{{id}}', { id: m.id })}
                                className='text-muted-foreground hover:text-destructive ml-0.5'
                                onClick={() => removeBundledChannel(m.id)}
                              >
                                <X className='size-3' />
                              </button>
                            )}
                          </Badge>
                        ))}
                        {availableToBundle.length > 0 && (
                          <NativeSelect
                            size='sm'
                            aria-label={t(
                              'Bundle upstream into passage #{{id}}',
                              { id: ch.id }
                            )}
                            className='w-32 text-xs'
                            value=''
                            onChange={(e) => {
                              const val = Number(e.target.value)
                              if (val > 0) addBundledChannel(val)
                            }}
                          >
                            <NativeSelectOption value=''>
                              + {t('Add upstream')}
                            </NativeSelectOption>
                            {availableToBundle.map((cand) => (
                              <NativeSelectOption key={cand.id} value={cand.id}>
                                #{cand.id} {cand.name}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        )}
                      </div>
                      {members.map((m) => {
                        const rLevel = classifyUpstreamRemark(m.remark)
                        if (!m.remark?.trim() || rLevel === 'info') return null
                        return (
                          <div
                            key={`rem-${m.id}`}
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-snug',
                              rLevel === 'critical'
                                ? 'bg-amber-500/15 font-medium text-amber-800 dark:text-amber-200'
                                : 'bg-blue-500/10 text-blue-800 dark:text-blue-200'
                            )}
                          >
                            {rLevel === 'critical' ? (
                              <AlertTriangle className='size-3 shrink-0' />
                            ) : (
                              <Info className='size-3 shrink-0' />
                            )}
                            <span>{m.remark.trim()}</span>
                          </div>
                        )
                      })}
                    </div>
                  </td>

                  <td className='border-r px-2.5 py-2.5 text-center align-middle font-semibold whitespace-nowrap'>
                    {ch.models?.length ?? 0}
                  </td>

                  <td className='border-r px-3 py-2.5 align-middle'>
                    <div className='flex flex-wrap items-center gap-1.5'>
                      <Input
                        aria-label={t(
                          'Passage #{{id}} default group rate (%)',
                          { id: ch.id }
                        )}
                        type='number'
                        min={0}
                        max={1000}
                        step='any'
                        placeholder={String(
                          Number((fallbackDefaultRatio * 100).toFixed(4))
                        )}
                        value={
                          explicitDefaultRatio === undefined
                            ? ''
                            : Number((explicitDefaultRatio * 100).toFixed(6))
                        }
                        onChange={(e) =>
                          setDefaultPct(
                            e.target.value === ''
                              ? undefined
                              : e.target.valueAsNumber
                          )
                        }
                        className='h-8 w-16 shrink-0 px-2 text-[13px] tabular-nums'
                      />
                      <span className='text-muted-foreground'>%</span>
                      <span className='text-muted-foreground text-xs whitespace-nowrap'>
                        (¥100 →{' '}
                        <b className='text-foreground'>
                          ¥{fmtRate(effectiveDefaultPct)}
                        </b>
                        )
                      </span>
                    </div>
                    <div className='mt-1.5 flex flex-wrap gap-1'>
                      {[100, 90, 85, 80, 70].map((pct) => (
                        <button
                          key={pct}
                          type='button'
                          onClick={() => setDefaultPct(pct)}
                          className={cn(
                            'rounded-md border px-1.5 py-0.5 text-xs whitespace-nowrap transition-colors',
                            explicitDefaultRatio !== undefined &&
                              Math.abs(explicitDefaultRatio * 100 - pct) <
                                0.0001
                              ? 'border-primary bg-primary/15 text-primary font-semibold'
                              : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                          )}
                        >
                          {pct === 100 ? t('Original') : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  </td>

                  <td className='border-r px-3 py-2.5 align-middle'>
                    <div className='flex flex-wrap items-center gap-1.5'>
                      {allowedGroups.length > 0 ? (
                        <Badge variant='warning' className='text-xs'>
                          {t('Whitelist ({{count}})', {
                            count: allowedGroups.length,
                          })}
                        </Badge>
                      ) : (
                        <Badge
                          variant='outline'
                          className='text-muted-foreground text-xs'
                        >
                          {t('Closed to all user groups')}
                        </Badge>
                      )}
                      {canOpenMoreGroups && (
                        <button
                          type='button'
                          disabled={props.isSaving}
                          className='text-primary text-xs font-medium underline-offset-2 hover:underline disabled:opacity-50'
                          onClick={() =>
                            props.onPersistGroupTransform(ch.id, (base) =>
                              openAllGroupsOnRule(base, props.allGroups)
                            )
                          }
                        >
                          {t('Open to all')}
                        </button>
                      )}
                      {customGroupEntries.slice(0, 3).map(([g, r]) => (
                        <Badge
                          key={g}
                          variant='secondary'
                          className='px-1.5 text-xs font-normal'
                        >
                          {g}: {fmtRate(r * 100)}%
                        </Badge>
                      ))}
                      {customGroupEntries.length > 3 && (
                        <span className='text-muted-foreground text-xs'>
                          +{customGroupEntries.length - 3}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className='px-3 py-2.5 text-right align-middle whitespace-nowrap'>
                    <div className='flex items-center justify-end gap-1.5 whitespace-nowrap'>
                      <Button
                        type='button'
                        variant={isFocused ? 'secondary' : 'outline'}
                        size='sm'
                        className='h-7 px-2 text-xs'
                        onClick={() =>
                          props.onSelectChannel(isFocused ? 'all' : ch.id)
                        }
                      >
                        {isFocused
                          ? t('All passages')
                          : t('Edit model details')}
                      </Button>
                      {isDirty && (
                        <>
                          <Button
                            type='button'
                            variant='ghost'
                            size='sm'
                            className='h-7 px-2 text-xs'
                            disabled={props.isSaving}
                            onClick={() => props.onResetChannel(ch.id)}
                          >
                            {t('Undo')}
                          </Button>
                          <Button
                            type='button'
                            size='sm'
                            className='h-7 px-2.5 text-xs'
                            disabled={invalid || props.isSaving}
                            onClick={() => props.onSaveChannel(ch.id)}
                          >
                            {t('Save row')}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
        </>
      )}
    </div>
  )
}
