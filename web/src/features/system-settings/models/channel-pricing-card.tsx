import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Columns3, Plus, Search, UserCheck, X } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { hasOperation } from '@/lib/admin-permissions'
import { useAuthStore } from '@/stores/auth-store'

import {
  getChannelPricing,
  saveChannelPricing,
  type ChannelPricingChannel,
  type ChannelPricingData,
  type ChannelPricingRule,
} from '../api'
import {
  buildPassageChannels,
  collectAllWorkbookGroups,
  isChannelRuleInvalid,
  sanitizeRuleForChannel,
  summarizeChannelRuleDiffs,
} from './channel-pricing-helpers'
import { UpstreamPricingSheet } from './channel-pricing-sheet'
import { QuickCreateGroupDialog } from './simple-group-manager-card'
import { SingleGroupPricingView } from './single-group-pricing-view'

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
  const [onlyDiscountedGroups, setOnlyDiscountedGroups] = useState(false)
  const [modelFilter, setModelFilter] = useState('')
  const [groupFilter, setGroupFilter] = useState('')
  const [filterVersion, setFilterVersion] = useState(0)
  const updateGroupFilter = useCallback((val: string) => {
    setGroupFilter(val)
    setFilterVersion((v) => v + 1)
  }, [])
  const [drafts, setDrafts] = useState<Record<number, ChannelPricingRule>>({})
  const [confirmTarget, setConfirmTarget] = useState<number | 'all' | null>(
    null
  )
  const [createGroupOpen, setCreateGroupOpen] = useState(false)
  const [createTargetChannelId, setCreateTargetChannelId] = useState<
    number | null
  >(null)
  const currentUser = useAuthStore((s) => s.auth.user)
  const canManageGroups = hasOperation(currentUser, 'groups')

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

  const saveMutation = useMutation({
    mutationFn: async (target: number | 'all') => {
      const ids = target === 'all' ? dirtyChannelIds : [target]
      let currentRevision = data.revision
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
        currentRevision = latest.revision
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
    <div className='flex max-h-full min-w-0 flex-col gap-4 overflow-y-auto pb-6 text-sm'>
      <div className='bg-muted/30 flex flex-col gap-3 rounded-xl border p-3.5'>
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
            <p className='text-muted-foreground text-xs leading-5'>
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
              return (
                <Button
                  key={ch.id}
                  type='button'
                  role='tab'
                  aria-selected={selected}
                  size='sm'
                  variant={selected ? 'default' : 'outline'}
                  className='h-7 gap-1.5 px-2.5 text-xs'
                  onClick={() => setSelectedChannelId(ch.id)}
                >
                  <span>
                    #{ch.id} ·{' '}
                    {(drafts[ch.id]?.label ?? ruleMap.get(ch.id)?.label)?.trim() ||
                      ch.name}
                  </span>
                  {(ch.member_channels?.length ?? 1) > 1 && (
                    <Badge
                      variant='secondary'
                      className='h-4 px-1 text-[10px] font-normal'
                    >
                      {t('{{count}} upstreams', {
                        count: ch.member_channels?.length ?? 1,
                      })}
                    </Badge>
                  )}
                  <span className='opacity-70'>
                    ({ch.models?.length ?? 0})
                  </span>
                  {dirty && (
                    <Badge
                      variant={selected ? 'secondary' : 'default'}
                      className='h-4 px-1 text-[10px]'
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
          onResetChannel={handleResetChannel}
          onSaveChannel={handleRequestSave}
        />
      )}
      {displayedChannels.length > 0 && viewMode !== 'group' && (
        <div className='flex flex-col gap-5'>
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
                rule={currentRule}
                savedRule={baseRule}
                exchange={data.exchange}
                vendorMap={vendorMap}
                modelFilter={modelFilter}
                groupFilter={groupFilter}
                filterVersion={filterVersion}
                onGroupFilterChange={updateGroupFilter}
                onlyDiscountedGroups={onlyDiscountedGroups}
                isDirty={!!draft}
                isSaving={saveMutation.isPending}
                onChangeRule={handleChangeRule}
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
            setDrafts((prev) => {
              const base =
                prev[targetId] ??
                ruleMap.get(targetId) ?? { channel_id: targetId }
              if (!base.allowed_groups || base.allowed_groups.length === 0) {
                return prev
              }
              if (base.allowed_groups.includes(createdGroup)) {
                return prev
              }
              return {
                ...prev,
                [targetId]: {
                  ...base,
                  allowed_groups: [
                    ...base.allowed_groups,
                    createdGroup,
                  ].sort(),
                },
              }
            })
          }
          setCreateTargetChannelId(null)
          setOnlyDiscountedGroups(false)
          updateGroupFilter(createdGroup)
          setSelectedFocusGroup(createdGroup)
        }}
      />
    </div>
  )
}
