import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Code2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { hasOperation } from '@/lib/admin-permissions'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  getChannelPricing,
  getSystemOptions,
  saveChannelPricing,
  updateSystemOption,
} from '../api'
import { getOptionValue } from '../hooks/use-system-options'
import { safeJsonParse } from '../utils/json-parser'
import { cloneGroupIntoChannelRules } from './channel-pricing-helpers'
import {
  describeDiscountPercent,
  QUICK_DISCOUNT_PRESETS,
} from './discount-reference'
import { GroupModelDiscountsDialog } from './group-model-discounts-dialog'

function badgeVariantForLevel(level: 'normal' | 'discounted' | 'warning') {
  if (level === 'warning') return 'warning' as const
  if (level === 'discounted') return 'default' as const
  return 'outline' as const
}

const fmtNum = (n: number) => Number(n.toFixed(4)).toString()

function invalidGroupIdentifier(name: string) {
  const trimmed = name.trim()
  return (
    !trimmed ||
    trimmed === '*' ||
    trimmed === 'auto' ||
    trimmed.includes(',') ||
    /[\r\n<>]/.test(trimmed)
  )
}

export function QuickCreateGroupDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (groupName: string) => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [groupName, setGroupName] = useState('')
  const [pct, setPct] = useState<number | undefined>(100)
  const [cloneFromGroup, setCloneFromGroup] = useState('')
  const [whitelistOnly, setWhitelistOnly] = useState(false)
  const currentUser = useAuthStore((s) => s.auth.user)
  const canEditPricing = hasOperation(currentUser, 'pricing')

  const groupsOptQuery = useQuery({
    queryKey: ['operation-options', 'groups', 'quick-create'],
    queryFn: async () => requireServerSuccess(await getSystemOptions('groups')),
    enabled: props.open,
    staleTime: 0,
  })

  const existingRatioMap = useMemo(() => {
    const raw = getOptionValue(groupsOptQuery.data?.data, {
      GroupRatio: '{"default":1}',
    }).GroupRatio
    return safeJsonParse<Record<string, number>>(raw, {
      fallback: { default: 1 },
      silent: true,
    })
  }, [groupsOptQuery.data?.data])

  const cloneTemplateOptions = useMemo(() => {
    const names = Object.keys(existingRatioMap)
      .filter((g) => g && g !== 'auto')
      .sort((a, b) => {
        if (a === 'default') return -1
        if (b === 'default') return 1
        return a.localeCompare(b)
      })
    return [
      {
        value: '',
        label: t('Do not clone (use default rate only)'),
      },
      ...names.map((g) => ({
        value: g,
        label: g === 'default' ? `${t('Default group')} (default)` : g,
        description: `${t('Default group rate')} ${fmtNum((existingRatioMap[g] ?? 1) * 100)}%`,
      })),
    ]
  }, [existingRatioMap, t])

  const trimmed = groupName.trim()
  const alreadyExists = Boolean(
    trimmed && Object.hasOwn(existingRatioMap, trimmed)
  )
  const badName = Boolean(trimmed && invalidGroupIdentifier(trimmed))
  const badPct =
    pct === undefined || !Number.isFinite(pct) || pct < 0 || pct > 100
  const hint = describeDiscountPercent(pct, t)

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!trimmed || alreadyExists || badName || badPct || pct === undefined) {
        throw new Error(t('Invalid group settings'))
      }
      const latestRes = requireServerSuccess(await getSystemOptions('groups'))
      const latestOpts = getOptionValue(latestRes.data, {
        GroupRatio: '{"default":1}',
        RestrictedGroups: '[]',
      })
      const targetRatio = Number((pct / 100).toPrecision(12))
      const nextMap = {
        ...safeJsonParse<Record<string, number>>(latestOpts.GroupRatio, {
          fallback: { default: 1 },
          silent: true,
        }),
        [trimmed]: targetRatio,
      }
      if (!Object.hasOwn(nextMap, 'default')) nextMap.default = 1
      const updates: Array<{ key: string; value: string }> = [
        { key: 'GroupRatio', value: JSON.stringify(nextMap, null, 2) },
      ]
      if (whitelistOnly) {
        const existingRestricted = safeJsonParse<string[]>(
          latestOpts.RestrictedGroups,
          { fallback: [], silent: true }
        )
        const nextRestricted = [
          ...new Set([...existingRestricted, trimmed]),
        ].sort()
        updates.push({
          key: 'RestrictedGroups',
          value: JSON.stringify(nextRestricted),
        })
      }
      requireServerSuccess(await updateSystemOption({ updates }, 'groups'))
      if (cloneFromGroup && canEditPricing) {
        let pricingSnapshot = await getChannelPricing()
        const clonedRules = cloneGroupIntoChannelRules(
          pricingSnapshot.rules,
          pricingSnapshot.channels,
          cloneFromGroup,
          trimmed,
          targetRatio
        )
        for (const item of clonedRules) {
          await saveChannelPricing(item.rule, pricingSnapshot.revision)
          pricingSnapshot = await getChannelPricing()
        }
      }
      return trimmed
    },
    onSuccess: async (createdName) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['channel-pricing'] }),
        client.invalidateQueries({ queryKey: ['groups'] }),
        client.invalidateQueries({ queryKey: ['operation-options'] }),
        client.invalidateQueries({ queryKey: ['pricing'] }),
      ])
      toast.success(
        t(
          'Customer group "{{name}}" created. Assign customer accounts to it in Team Users.',
          { name: createdName }
        )
      )
      setGroupName('')
      setPct(100)
      setCloneFromGroup('')
      setWhitelistOnly(false)
      props.onOpenChange(false)
      props.onCreated?.(createdName)
    },
    onError: (err) => handleServerError(err),
  })

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('Create customer user group')}
      description={t(
        'Creates a private customer group (invisible to other users). You can then set channel/model discounts and assign customer accounts in Team Users.'
      )}
      footer={
        <div className='flex justify-end gap-2'>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button
            type='button'
            disabled={
              !trimmed ||
              alreadyExists ||
              badName ||
              badPct ||
              groupsOptQuery.isLoading ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            {t('Create user group')}
          </Button>
        </div>
      }
    >
      <div className='space-y-4 py-1 text-xs'>
        <div className='space-y-1.5'>
          <label className='text-foreground block font-medium'>
            {t('Group name')}
          </label>
          <Input
            aria-label={t('Group name')}
            placeholder={t('e.g. VIP3 or JiaxingStudio')}
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
          />
          {alreadyExists && (
            <p className='text-destructive'>
              {t('This user group already exists.')}
            </p>
          )}
          {badName && (
            <p className='text-destructive'>
              {t('Group name cannot contain commas, *, or auto.')}
            </p>
          )}
        </div>

        <div className='space-y-1.5'>
          <label className='text-foreground block font-medium'>
            {t('Clone discounts from existing group (optional)')}
          </label>
          <ComboboxInput
            aria-label={t('Clone discounts from existing group (optional)')}
            options={cloneTemplateOptions}
            value={cloneFromGroup}
            onValueChange={(val) => {
              setCloneFromGroup(val)
              if (val && Object.hasOwn(existingRatioMap, val)) {
                setPct(Number(fmtNum((existingRatioMap[val] ?? 1) * 100)))
              }
            }}
            placeholder={t('Do not clone (use default rate only)')}
            emptyText={t('No matching user groups')}
          />
          <p className='text-muted-foreground text-[11px]'>
            {t(
              'When selected, automatically copies the template group’s default rate, exclusive passage visibility, and per-passage/model discounts.'
            )}
          </p>
        </div>

        <div className='space-y-2'>
          <label className='text-foreground block font-medium'>
            {t('Default group rate')} (%)
          </label>
          <div className='flex flex-wrap items-center gap-2'>
            <Input
              aria-label={`${t('Default group rate')} (%)`}
              type='number'
              min={0}
              max={100}
              step='any'
              className='w-28 tabular-nums'
              value={pct ?? ''}
              onChange={(e) =>
                setPct(
                  e.target.value === '' ? undefined : e.target.valueAsNumber
                )
              }
            />
            <span>%</span>
            {hint && (
              <Badge
                variant={hint.level === 'warning' ? 'warning' : 'secondary'}
              >
                {hint.badgeText}
              </Badge>
            )}
          </div>

          <div className='flex flex-wrap gap-1.5'>
            {QUICK_DISCOUNT_PRESETS.map((preset) => (
              <Button
                key={preset.pct}
                type='button'
                size='sm'
                variant={pct === preset.pct ? 'default' : 'outline'}
                className='h-6 px-2 text-[11px]'
                onClick={() => setPct(preset.pct)}
              >
                {t(preset.labelKey)}
              </Button>
            ))}
          </div>

          {pct !== undefined && Number.isFinite(pct) && pct >= 0 && (
            <div className='bg-muted/40 text-muted-foreground rounded-lg border p-2.5 tabular-nums'>
              {t('Price reference')}: ¥100 →{' '}
              <b className='text-foreground'>¥{fmtNum(pct)}</b> · ¥10 →{' '}
              <b className='text-foreground'>¥{fmtNum(pct / 10)}</b>
            </div>
          )}

          {hint?.warningText && (
            <div
              role='alert'
              className='flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200'
            >
              <AlertTriangle className='mt-0.5 size-4 shrink-0' />
              <span>{hint.warningText}</span>
            </div>
          )}
        </div>

        <div className='bg-muted/30 flex items-center justify-between gap-3 rounded-lg border p-3'>
          <div className='space-y-0.5'>
            <div className='text-foreground font-medium'>
              {t('Dedicated whitelist-only group')}
            </div>
            <p className='text-muted-foreground text-[11px]'>
              {t(
                'When enabled, all passages and models are closed by default for this group until explicitly authorized.'
              )}
            </p>
          </div>
          <Switch
            checked={whitelistOnly}
            aria-label={t('Dedicated whitelist-only group')}
            onCheckedChange={setWhitelistOnly}
          />
        </div>
      </div>
    </Dialog>
  )
}

export function SimpleGroupManagerCard(props: {
  groupRatioJson: string
  userUsableGroupsJson: string
  restrictedGroupsJson?: string
  onSwitchAdvanced?: () => void
  onSaved?: () => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()

  const savedRatios = useMemo(() => {
    const parsed = safeJsonParse<Record<string, number>>(props.groupRatioJson, {
      fallback: { default: 1 },
      silent: true,
    })
    if (!Object.hasOwn(parsed, 'default')) parsed.default = 1
    return parsed
  }, [props.groupRatioJson])

  const savedUsable = useMemo(
    () =>
      safeJsonParse<Record<string, string>>(props.userUsableGroupsJson, {
        fallback: { default: '标准用户组' },
        silent: true,
      }),
    [props.userUsableGroupsJson]
  )

  const [draftRatios, setDraftRatios] = useState<Record<string, number> | null>(
    null
  )
  const [draftUsable, setDraftUsable] = useState<Record<string, string> | null>(
    null
  )
  const [draftRestricted, setDraftRestricted] = useState<string[] | null>(null)
  const [search, setSearch] = useState('')
  const [newName, setNewName] = useState('')
  const [newPct, setNewPct] = useState<number | undefined>(100)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [detailGroup, setDetailGroup] = useState<string | null>(null)
  const currentUser = useAuthStore((s) => s.auth.user)
  const canEditPricing = !currentUser || hasOperation(currentUser, 'pricing')

  const groupsOptQuery = useQuery({
    queryKey: ['operation-options', 'groups'],
    queryFn: async () => requireServerSuccess(await getSystemOptions('groups')),
    enabled: props.restrictedGroupsJson === undefined,
    refetchOnWindowFocus: false,
  })

  const savedRestricted = useMemo(() => {
    const raw =
      props.restrictedGroupsJson ??
      getOptionValue(groupsOptQuery.data?.data, { RestrictedGroups: '[]' })
        .RestrictedGroups
    return safeJsonParse<string[]>(raw, { fallback: [], silent: true })
  }, [props.restrictedGroupsJson, groupsOptQuery.data?.data])

  const channelPricingQuery = useQuery({
    queryKey: ['channel-pricing'],
    queryFn: getChannelPricing,
    enabled: canEditPricing,
    refetchOnWindowFocus: false,
  })

  const currentRatios = draftRatios ?? savedRatios
  const currentUsable = draftUsable ?? savedUsable
  const currentRestricted = draftRestricted ?? savedRestricted

  const channelRuleCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const rule of channelPricingQuery.data?.rules ?? []) {
      const touched = new Set<string>([
        ...(rule.allowed_groups ?? []),
        ...Object.values(rule.model_allowed_groups ?? {}).flat(),
        ...Object.keys(rule.group_disabled_models ?? {}),
        ...Object.keys(rule.group_ratios ?? {}),
        ...Object.keys(rule.group_model_ratios ?? {}),
      ])
      for (const g of touched) {
        counts.set(g, (counts.get(g) ?? 0) + 1)
      }
    }
    return counts
  }, [channelPricingQuery.data?.rules])

  const savedGroupNames = useMemo(() => {
    const all = Object.keys(savedRatios)
    return all.sort((a, b) => {
      if (a === 'default') return -1
      if (b === 'default') return 1
      return a.localeCompare(b)
    })
  }, [savedRatios])

  const groupNames = useMemo(() => {
    const all = Object.keys(currentRatios)
    return all.sort((a, b) => {
      if (a === 'default') return -1
      if (b === 'default') return 1
      return a.localeCompare(b)
    })
  }, [currentRatios])

  const kw = search.trim().toLowerCase()
  const visibleGroups = kw
    ? groupNames.filter((g) => g.toLowerCase().includes(kw))
    : groupNames

  const isDirty =
    draftRatios !== null || draftUsable !== null || draftRestricted !== null

  const toggleGroupRestricted = (group: string, restricted: boolean) => {
    if (group === 'default') return
    const nextSet = new Set(currentRestricted)
    if (restricted) nextSet.add(group)
    else nextSet.delete(group)
    setDraftRestricted([...nextSet].sort())
  }

  const updateGroupPct = (group: string, pctVal?: number) => {
    const base = { ...currentRatios }
    base[group] = pctVal === undefined ? 1 : pctVal / 100
    setDraftRatios(base)
  }

  const makeGroupPrivate = (group: string) => {
    if (group === 'default') return
    const next = { ...currentUsable }
    delete next[group]
    setDraftUsable(next)
  }

  const removeGroup = (group: string) => {
    if (group === 'default') return
    const nextR = { ...currentRatios }
    delete nextR[group]
    setDraftRatios(nextR)
    if (Object.hasOwn(currentUsable, group)) {
      const nextU = { ...currentUsable }
      delete nextU[group]
      setDraftUsable(nextU)
    }
    if (currentRestricted.includes(group)) {
      setDraftRestricted(currentRestricted.filter((item) => item !== group))
    }
  }

  const handleQuickAddRow = () => {
    const trimmed = newName.trim()
    if (
      !trimmed ||
      invalidGroupIdentifier(trimmed) ||
      Object.hasOwn(currentRatios, trimmed) ||
      newPct === undefined ||
      !Number.isFinite(newPct) ||
      newPct < 0 ||
      newPct > 100
    ) {
      return
    }
    setDraftRatios({
      ...currentRatios,
      [trimmed]: Number((newPct / 100).toPrecision(12)),
    })
    setNewName('')
    setNewPct(100)
  }

  const hasInvalid = Object.entries(currentRatios).some(
    ([g, r]) =>
      invalidGroupIdentifier(g) || !Number.isFinite(r) || r < 0 || r > 10
  )

  const lowPriceWarnings = Object.entries(currentRatios).filter(
    ([, r]) => r === 0 || (r > 0 && r < 0.2)
  )

  const saveMutation = useMutation({
    mutationFn: async () => {
      const updates: Array<{ key: string; value: string }> = [
        { key: 'GroupRatio', value: JSON.stringify(currentRatios, null, 2) },
      ]
      if (draftUsable !== null) {
        updates.push({
          key: 'UserUsableGroups',
          value: JSON.stringify(currentUsable, null, 2),
        })
      }
      if (draftRestricted !== null) {
        updates.push({
          key: 'RestrictedGroups',
          value: JSON.stringify(currentRestricted),
        })
      }
      requireServerSuccess(await updateSystemOption({ updates }, 'groups'))
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['operation-options'] }),
        client.invalidateQueries({ queryKey: ['channel-pricing'] }),
        client.invalidateQueries({ queryKey: ['groups'] }),
        client.invalidateQueries({ queryKey: ['pricing'] }),
      ])
      setDraftRatios(null)
      setDraftUsable(null)
      setDraftRestricted(null)
      setConfirmOpen(false)
      props.onSaved?.()
      toast.success(t('Customer user groups saved'))
    },
    onError: (err) => {
      setConfirmOpen(false)
      handleServerError(err)
    },
  })

  const newHint = describeDiscountPercent(newPct, t)

  return (
    <div className='flex min-w-0 flex-col gap-4 pb-8 text-[13px]'>
      {/* 3-Step Plain Chinese Staff Guide */}
      <div className='bg-muted/30 flex shrink-0 flex-col gap-3.5 rounded-xl border p-4'>
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div className='min-w-0 flex-1 space-y-1'>
            <div className='text-foreground text-sm font-semibold'>
              {t('Three-step customer group & discount workflow')}
            </div>
            <p className='text-muted-foreground text-[13px] leading-5'>
              {t(
                'Step 1: Create the customer group and set its global default discount below → Step 2: Optionally fine-tune per-channel or per-model discounts in Edit Model Prices → Step 3: Assign the customer account to this group in Team Users.'
              )}
            </p>
          </div>
          <div className='flex shrink-0 flex-wrap items-center gap-2'>
            {props.onSwitchAdvanced && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={props.onSwitchAdvanced}
              >
                <Code2 data-icon='inline-start' />
                {t('Advanced routing rules')}
              </Button>
            )}
            {isDirty && (
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => {
                  setDraftRatios(null)
                  setDraftUsable(null)
                  setDraftRestricted(null)
                }}
              >
                {t('Reset all changes')}
              </Button>
            )}
            <Button
              type='button'
              size='sm'
              disabled={!isDirty || hasInvalid || saveMutation.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              {t('Save group settings')}
            </Button>
          </div>
        </div>

        {/* Quick Add Customer Group Bar */}
        <div className='bg-card flex flex-wrap items-center gap-2 rounded-lg border p-3 text-xs'>
          <b className='text-foreground whitespace-nowrap'>
            {t('Quick add customer group')}:
          </b>
          <Input
            aria-label={t('New customer group name')}
            className='h-8 w-44 text-xs'
            placeholder={t('e.g. VIP3 or JiaxingStudio')}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <div className='flex items-center gap-1'>
            <Input
              aria-label={t('New group default rate (%)')}
              type='number'
              min={0}
              max={100}
              step='any'
              className='h-8 w-20 text-xs tabular-nums'
              value={newPct ?? ''}
              onChange={(e) =>
                setNewPct(
                  e.target.value === '' ? undefined : e.target.valueAsNumber
                )
              }
            />
            <span className='text-muted-foreground'>%</span>
          </div>
          {newHint && newPct !== 100 && (
            <Badge
              variant={newHint.level === 'warning' ? 'warning' : 'secondary'}
            >
              {newHint.badgeText}
            </Badge>
          )}
          <div className='flex flex-wrap gap-1.5'>
            {QUICK_DISCOUNT_PRESETS.slice(0, 5).map((preset) => (
              <Button
                key={preset.pct}
                type='button'
                size='sm'
                variant={newPct === preset.pct ? 'default' : 'outline'}
                className='h-7 px-2.5 text-xs'
                onClick={() => setNewPct(preset.pct)}
              >
                {t(preset.labelKey)}
              </Button>
            ))}
          </div>
          <Button
            type='button'
            size='sm'
            className='h-8 text-xs'
            disabled={
              !newName.trim() ||
              invalidGroupIdentifier(newName) ||
              Object.hasOwn(currentRatios, newName.trim()) ||
              newPct === undefined ||
              newPct < 0 ||
              newPct > 100
            }
            onClick={handleQuickAddRow}
          >
            <Plus data-icon='inline-start' />
            {t('Add group')}
          </Button>
        </div>
      </div>

      {/* Search & Excel Group Table */}
      <div className='bg-card shrink-0 overflow-hidden rounded-xl border shadow-xs'>
        <div className='bg-muted/40 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
          <div className='flex items-center gap-2'>
            <h4 className='text-foreground text-sm font-semibold'>
              {t('Customer user groups')} ({visibleGroups.length})
            </h4>
            {isDirty && (
              <Badge variant='default'>{t('Unsaved changes')}</Badge>
            )}
          </div>
          <Input
            className='h-8 w-56 text-xs'
            placeholder={t('Filter user groups')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className='relative max-h-[72vh] w-full overflow-auto'>
          <table className='w-full min-w-[900px] border-collapse text-[13px] tabular-nums'>
            <thead className='sticky top-0 z-20 bg-slate-100 shadow-[0_1px_0_var(--border)] dark:bg-slate-900'>
              <tr className='border-b bg-slate-100 dark:bg-slate-900'>
                <th className='sticky left-0 z-30 min-w-44 border-r bg-slate-100 px-3.5 py-2.5 text-left font-semibold whitespace-nowrap shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)] dark:bg-slate-900'>
                  {t('Group name')}
                </th>
                <th className='min-w-72 border-r px-3.5 py-2.5 text-left font-semibold whitespace-nowrap'>
                  {t('Default group rate')} (%)
                </th>
                <th className='min-w-48 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                  {t('Price reference')}
                </th>
                <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                  {t('Custom channel/model discounts')}
                </th>
                <th className='min-w-44 border-r px-3 py-2.5 text-left font-semibold whitespace-nowrap'>
                  {t('Privacy & visibility')}
                </th>
                <th className='w-32 px-3 py-2.5 text-right font-semibold whitespace-nowrap'>
                  {t('Actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleGroups.map((g, rowIdx) => {
                const isDefault = g === 'default'
                const ratio = currentRatios[g] ?? 1
                const pctVal = Number((ratio * 100).toFixed(6))
                const hint = describeDiscountPercent(pctVal, t)
                const chCount = channelRuleCounts.get(g) ?? 0
                const isPublicSelectable = Object.hasOwn(currentUsable, g)
                const isOddRow = rowIdx % 2 === 1

                return (
                  <tr
                    key={g}
                    className={cn(
                      'group border-b transition-colors last:border-b-0 hover:bg-blue-50/35 dark:hover:bg-slate-800/50',
                      isOddRow
                        ? 'bg-slate-50/70 dark:bg-slate-900/40'
                        : 'bg-white dark:bg-slate-950',
                      hint?.level === 'warning' && 'bg-amber-50/85 dark:bg-amber-950/35'
                    )}
                  >
                    <td
                      className={cn(
                        'sticky left-0 z-10 border-r px-3 py-2.5 align-middle shadow-[2px_0_4px_-2px_rgba(15,23,42,0.1)] group-hover:bg-blue-50/80 dark:group-hover:bg-slate-800',
                        isOddRow
                          ? 'bg-slate-50 dark:bg-slate-900'
                          : 'bg-white dark:bg-slate-950'
                      )}
                    >
                      <div className='flex items-center gap-1.5'>
                        <span className='bg-muted text-muted-foreground inline-flex h-4.5 min-w-6 items-center justify-center rounded px-1 font-mono text-[10px] font-semibold'>
                          #{String(rowIdx + 1).padStart(2, '0')}
                        </span>
                        <b className='text-foreground'>{g}</b>
                        {isDefault && (
                          <Badge variant='secondary' className='gap-1'>
                            <Lock className='size-3' />
                            {t('System default')}
                          </Badge>
                        )}
                      </div>
                    </td>

                    <td className='border-r px-3.5 py-2.5 align-middle'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <div className='flex items-center gap-1'>
                          <Input
                            aria-label={`${g} ${t('Default group rate')} (%)`}
                            type='number'
                            min={0}
                            max={1000}
                            step='any'
                            className='h-8 w-20 px-2 text-[13px] tabular-nums'
                            value={pctVal}
                            onChange={(e) =>
                              updateGroupPct(
                                g,
                                e.target.value === ''
                                  ? undefined
                                  : e.target.valueAsNumber
                              )
                            }
                          />
                          <span className='text-muted-foreground'>%</span>
                        </div>
                        {hint && (
                          <Badge variant={badgeVariantForLevel(hint.level)}>
                            {hint.badgeText}
                          </Badge>
                        )}
                        <div className='flex flex-wrap items-center gap-1'>
                          {[100, 90, 85, 80, 70, 50].map((presetPct) => (
                            <button
                              key={presetPct}
                              type='button'
                              onClick={() => updateGroupPct(g, presetPct)}
                              className={cn(
                                'rounded-md border px-2 py-0.5 text-xs transition-colors',
                                pctVal === presetPct
                                  ? 'border-primary bg-primary/15 text-primary font-semibold'
                                  : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                              )}
                            >
                              {presetPct === 100
                                ? t('Original')
                                : `${presetPct}%`}
                            </button>
                          ))}
                        </div>
                      </div>
                      {hint?.warningText && (
                        <div className='mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300'>
                          {hint.warningText}
                        </div>
                      )}
                    </td>

                    <td className='text-muted-foreground border-r px-3 py-2.5 align-middle'>
                      <span className='whitespace-nowrap'>
                        ¥100 →{' '}
                        <b className='text-foreground'>¥{fmtNum(pctVal)}</b>
                      </span>{' '}
                      ·{' '}
                      <span className='whitespace-nowrap'>
                        ¥10 →{' '}
                        <b className='text-foreground'>
                          ¥{fmtNum(pctVal / 10)}
                        </b>
                      </span>
                    </td>

                    <td className='border-r px-3 py-2.5 align-middle'>
                      {chCount > 0 ? (
                        <Badge variant='secondary'>
                          {t('Configured on {{count}} channels', {
                            count: chCount,
                          })}
                        </Badge>
                      ) : (
                        <span className='text-muted-foreground'>
                          {t('Uses group default only')}
                        </span>
                      )}
                    </td>

                    <td className='border-r px-3 py-2.5 align-middle'>
                      {isDefault && (
                        <span className='text-muted-foreground'>
                          {t('Public standard group')}
                        </span>
                      )}
                      {!isDefault && isPublicSelectable && (
                        <div className='flex flex-wrap items-center gap-1.5'>
                          <Badge variant='warning'>
                            {t('Publicly visible to all users')}
                          </Badge>
                          <Button
                            type='button'
                            size='sm'
                            variant='link'
                            className='h-auto p-0 text-[11px]'
                            onClick={() => makeGroupPrivate(g)}
                          >
                            {t('Set to customer-private')}
                          </Button>
                        </div>
                      )}
                      {!isDefault && !isPublicSelectable && (
                        <div className='flex flex-col gap-1.5'>
                          <span className='text-muted-foreground inline-flex items-center gap-1'>
                            <ShieldCheck className='size-3.5 text-emerald-600 dark:text-emerald-400' />
                            {t('Customer-private (admin assigned only)')}
                          </span>
                          <label className='text-muted-foreground inline-flex items-center gap-1.5 text-[11px]'>
                            <Switch
                              size='sm'
                              checked={currentRestricted.includes(g)}
                              aria-label={`${g} ${t('Dedicated whitelist-only group')}`}
                              onCheckedChange={(checked) =>
                                toggleGroupRestricted(g, checked)
                              }
                            />
                            <span>{t('Whitelist-only mode')}</span>
                          </label>
                        </div>
                      )}
                    </td>

                    <td className='px-3 py-2.5 text-right align-middle whitespace-nowrap'>
                      <div className='flex items-center justify-end gap-1.5'>
                        {canEditPricing && (
                          <Button
                            type='button'
                            size='sm'
                            variant='outline'
                            className='h-7 px-2.5 text-xs'
                            disabled={
                              !Object.hasOwn(savedRatios, g) ||
                              channelPricingQuery.isLoading
                            }
                            title={
                              !Object.hasOwn(savedRatios, g)
                                ? t(
                                    'Save group settings first before editing model discounts'
                                  )
                                : undefined
                            }
                            onClick={() => setDetailGroup(g)}
                          >
                            {t('Details')}
                          </Button>
                        )}
                        {!isDefault && (
                          <Button
                            type='button'
                            size='sm'
                            variant='ghost'
                            className='text-destructive hover:text-destructive h-7 px-2'
                            disabled={chCount > 0}
                            title={
                              chCount > 0
                                ? t(
                                    'Clear custom channel discounts for this group before deleting'
                                  )
                                : t('Delete')
                            }
                            onClick={() => removeGroup(g)}
                          >
                            <Trash2 className='size-3.5' />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Save group settings')}
        desc={
          <div className='space-y-2 text-xs'>
            <p>
              {t(
                'Confirm saving customer user-group default discounts? Changes apply immediately.'
              )}
            </p>
            {lowPriceWarnings.length > 0 && (
              <div className='flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200'>
                <AlertTriangle className='mt-0.5 size-4 shrink-0' />
                <div>
                  <b>{t('Low-price safety check')}:</b>{' '}
                  {lowPriceWarnings
                    .map(
                      ([g, r]) =>
                        `${g} (${Number((r * 100).toFixed(4))}%)`
                    )
                    .join(', ')}
                </div>
              </div>
            )}
          </div>
        }
        handleConfirm={() => saveMutation.mutate()}
        isLoading={saveMutation.isPending}
      />

      {canEditPricing && (
        <GroupModelDiscountsDialog
          open={detailGroup !== null}
          onOpenChange={(open) => {
            if (!open) setDetailGroup(null)
          }}
          initialGroup={detailGroup ?? 'default'}
          allGroups={savedGroupNames}
          groupDefaultRates={currentRatios}
          restrictedGroups={currentRestricted}
          hasUnsavedParentGroupChanges={
            draftRatios !== null || draftRestricted !== null
          }
          pricingData={channelPricingQuery.data}
        />
      )}
    </div>
  )
}
