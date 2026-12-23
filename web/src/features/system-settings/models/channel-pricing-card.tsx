import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { StaticDataTable } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { FieldGroup, FieldSet, FieldLegend } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { billingKind } from '@/features/pricing/lib/estimate'
import type { PricingModel } from '@/features/pricing/types'
import { UsageQuote } from '@/features/pricing/usage-quote'

import {
  getChannelPricing,
  saveChannelPricing,
  type ChannelBase,
  type ChannelPricingRule,
  type ChannelPricingData,
  type ChannelPricingChannel,
} from '../api'

const GroupPricingSection = lazy(async () => ({
  default: (await import('@/features/pricing/components/model-details'))
    .GroupPricingSection,
}))
const fmt = (n: number) => Number(n.toFixed(9)).toString()
function RateInput({
  label,
  value,
  onChange,
  max = 100,
  min = 0,
  hint,
}: {
  label: string
  value?: number
  onChange: (n?: number) => void
  max?: number
  min?: number
  hint?: string
}) {
  return (
    <Input
      className='w-28 tabular-nums'
      aria-label={label}
      type='number'
      step='any'
      min={min}
      max={max}
      placeholder={hint}
      value={value ?? ''}
      onChange={(e) =>
        onChange(e.target.value === '' ? undefined : e.target.valueAsNumber)
      }
    />
  )
}
export function ChannelPricingCard() {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['channel-pricing'],
    queryFn: getChannelPricing,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const [id, setId] = useState<number>()
  const [selected, setGroup] = useState('default')
  if (query.isError) {
    return <Button onClick={() => void query.refetch()}>{t('Retry')}</Button>
  }
  if (!query.data) return <p>{t('Loading...')}</p>
  const data = query.data
  const groups = [
    ...new Set(data.channels.flatMap((c) => Object.keys(c.groups))),
  ].sort()
  const group = groups.includes(selected) ? selected : (groups[0] ?? '')
  const channels = data.channels.filter((c) => Object.hasOwn(c.groups, group))
  const ch =
    channels.find((c) => c.id === id) ??
    channels.find((c) => c.models?.length) ??
    channels[0]
  if (!ch) return <p>{t('No channels')}</p>
  return (
    <ChannelEditor
      key={ch.id}
      ch={ch}
      data={data}
      select={setId}
      channels={channels}
      group={group}
      groups={groups}
      setGroup={setGroup}
    />
  )
}
function ChannelEditor({
  ch,
  data,
  select,
  channels,
  group,
  groups,
  setGroup,
}: {
  ch: ChannelPricingChannel
  data: ChannelPricingData
  select: (id: number) => void
  channels: ChannelPricingChannel[]
  group: string
  groups: string[]
  setGroup: (group: string) => void
}) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [draft, setDraft] = useState<{
    rule: ChannelPricingRule
    revision: string
  }>()
  const [confirm, setConfirm] = useState(false)
  const [filter, setFilter] = useState('')
  const [manual, setManual] = useState<string>()
  const rule: ChannelPricingRule = draft?.rule ??
    data.rules.find((r) => r.channel_id === ch.id) ?? { channel_id: ch.id }
  const edit = (patch: Partial<ChannelPricingRule>) =>
    setDraft({
      rule: { ...rule, ...patch },
      revision: draft?.revision ?? data.revision,
    })
  const models = ch.models ?? []
  const vendors = new Map(data.vendors?.map((v) => [v.id, v.name]))
  const vendor = (m: PricingModel) =>
    m.vendor_name || (m.vendor_id && vendors.get(m.vendor_id)) || ''
  const { exchange } = data
  const groupRate = rule.group_ratios?.[group]
  const overrides = rule.group_model_ratios?.[group] ?? {}
  const defaultRate = ch.groups[group] ?? 1
  const inherited = groupRate ?? defaultRate
  const defaultScale = rule.default_scale ?? 1
  const scale = (b?: ChannelBase) => (b ? (b.scale ?? 1) : defaultScale)
  const rate = (m: PricingModel) => overrides[m.model_name] ?? inherited
  const save = useMutation({
    mutationFn: () => saveChannelPricing(rule, draft?.revision ?? ''),
    onSuccess: async () => {
      await Promise.all(
        ['channel-pricing', 'pricing'].map((key) =>
          client.invalidateQueries({ queryKey: [key] })
        )
      )
      setDraft(undefined)
      setManual(undefined)
      setConfirm(false)
      toast.success(t('Channel pricing saved'))
    },
    onError: () => {
      setConfirm(false)
      toast.error(t('Check prices or reload to get the latest changes.'))
    },
  })
  function discount(value?: number, name?: string) {
    const values = { ...(name ? overrides : rule.group_ratios) }
    const key = name ?? group
    if (value === undefined) delete values[key]
    else values[key] = value / 100
    if (!name) {
      edit({ group_ratios: values })
      return
    }
    const rows = { ...rule.group_model_ratios, [group]: values }
    if (!Object.keys(values).length) delete rows[group]
    edit({ group_model_ratios: rows })
  }
  function update(name: string, base?: ChannelBase) {
    const bases = { ...rule.bases }
    if (base) bases[name] = base
    else delete bases[name]
    edit({ bases })
  }
  function baseFields(m: PricingModel) {
    const name = m.model_name,
      b = rule.bases?.[name],
      kind = billingKind(m)
    if (
      b?.input_cny === undefined &&
      b?.request_cny === undefined &&
      (manual !== name || kind === 'variable')
    ) {
      return (
        <div className='grid justify-items-start gap-1'>
          <RateInput
            label={`${name} ${t('Model tariff (%)')}`}
            value={
              b?.scale === undefined ? undefined : Number(fmt(b.scale * 100))
            }
            max={10000}
            hint={fmt(defaultScale * 100)}
            onChange={(v) =>
              update(name, v === undefined ? undefined : { scale: v / 100 })
            }
          />
          {kind !== 'variable' && b?.scale === undefined && (
            <Button
              size='sm'
              variant='link'
              className='h-auto p-0 text-xs'
              onClick={() => setManual(name)}
            >
              {t('Set a fixed price')}
            </Button>
          )}
        </div>
      )
    }
    if (kind === 'request') {
      return (
        <RateInput
          label={`${name} ¥`}
          max={1e8}
          value={b?.request_cny}
          hint={fmt((m.model_price ?? 0) * exchange)}
          onChange={(v) =>
            update(name, v === undefined ? undefined : { request_cny: v })
          }
        />
      )
    }
    const input = Number(fmt(m.model_ratio * 2 * exchange)),
      output = Number(fmt(m.model_ratio * 2 * m.completion_ratio * exchange))
    return (
      <div className='flex gap-2'>
        <RateInput
          label={`${name} ${t('Input')}`}
          min={1e-9}
          max={1e8}
          value={b?.input_cny}
          hint={String(input)}
          onChange={(v) =>
            update(
              name,
              v === undefined
                ? undefined
                : { input_cny: v, output_cny: b?.output_cny ?? output }
            )
          }
        />
        <RateInput
          label={`${name} ${t('Output')}`}
          max={1e8}
          value={b?.output_cny}
          hint={String(output)}
          onChange={(v) =>
            update(
              name,
              v === undefined
                ? undefined
                : { input_cny: b?.input_cny ?? input, output_cny: v }
            )
          }
        />
      </div>
    )
  }
  function quote(m: PricingModel, stage: 'list' | 'channel' | 'final') {
    const b = stage === 'list' ? undefined : rule.bases?.[m.model_name],
      r = (stage === 'list' ? 1 : scale(b)) * (stage === 'final' ? rate(m) : 1),
      kind = billingKind(m)
    if (kind === 'variable') {
      return (
        <UsageQuote
          model={{
            ...m,
            enable_groups: [group],
            group_ratio: { [group]: r },
          }}
          options={{
            unit: 'M',
            group,
            recharge: false,
            rate: exchange,
            exchange,
          }}
          fallback={
            <details className='max-w-md whitespace-normal'>
              <summary className='cursor-pointer'>
                {t('Usage rules')} × {fmt(r)}
              </summary>
              <Suspense fallback={null}>
                <GroupPricingSection
                  hideTitle
                  viewerPricing
                  model={{ ...m, enable_groups: [group] }}
                  groupRatio={{ [group]: r }}
                  usableGroup={{
                    [group]: { desc: group, ratio: r },
                  }}
                  autoGroups={[]}
                  priceRate={exchange}
                  usdExchangeRate={exchange}
                  tokenUnit='M'
                  showRechargePrice={false}
                />{' '}
              </Suspense>
            </details>
          }
        />
      )
    }
    if (kind === 'request') {
      return `¥${fmt((b?.request_cny ?? (m.model_price ?? 0) * exchange) * r)}`
    }
    return `¥${fmt(
      (b?.input_cny ?? m.model_ratio * 2 * exchange) * r
    )} / ¥${fmt(
      (b?.output_cny ?? m.model_ratio * 2 * m.completion_ratio * exchange) * r
    )}`
  }
  const invalid = (v: number, max = 1) =>
    !Number.isFinite(v) || v < 0 || v > max || (v !== 0 && v < 1e-9)
  const bad =
    invalid(defaultScale, 100) ||
    Object.values(rule.group_ratios ?? {}).some((v) => invalid(v)) ||
    Object.values(rule.group_model_ratios ?? {}).some((row) =>
      Object.values(row).some((v) => invalid(v))
    ) ||
    Object.values(rule.bases ?? {}).some(
      (b) =>
        b.input_cny === 0 ||
        Object.values(b).some((v) => invalid(v, 1e8)) ||
        (b.scale !== undefined && invalid(b.scale, 100))
    )
  return (
    <div className='flex max-h-full min-w-0 flex-col gap-4 overflow-y-auto pb-4 text-sm'>
      <FieldSet className='gap-3 rounded-xl border p-4'>
        <FieldLegend>{t('Account group discounts')}</FieldLegend>
        <FieldGroup className='grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_2fr_1fr_1fr]'>
          <label className='grid min-w-0 gap-2'>
            {t('User group')}
            <NativeSelect
              className='w-full'
              value={group}
              disabled={!!draft}
              onChange={(e) => setGroup(e.target.value)}
            >
              {groups.map((g) => (
                <NativeSelectOption key={g} value={g}>
                  {g}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <label className='grid min-w-0 gap-2'>
            {t('Upstream channel')}
            <NativeSelect
              className='w-full'
              value={ch.id}
              disabled={!!draft}
              onChange={(e) => select(Number(e.target.value))}
            >
              {channels.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  #{c.id} · {c.name} {c.status !== 1 ? t('Disabled') : ''}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          <div className='grid gap-2'>
            {t('Default group rate')}
            <b className='flex h-8 items-center tabular-nums'>
              {fmt(defaultRate * 100)}%
            </b>
          </div>
          <label className='grid gap-2'>
            {t('Channel rate (%)')}
            <RateInput
              label={t('Channel rate (%)')}
              value={
                groupRate === undefined
                  ? undefined
                  : Number(fmt(groupRate * 100))
              }
              hint={fmt(defaultRate * 100)}
              onChange={(v) => discount(v)}
            />
          </label>
        </FieldGroup>
        <p className='text-muted-foreground leading-6'>
          {t(
            'All members share one discount. Model overrides channel, then group. Blank inherits, 80 means 20% off and 0 means free.'
          )}
        </p>
      </FieldSet>
      <FieldSet className='gap-3 rounded-xl border p-4'>
        <FieldLegend>{t('Channel tariff for all groups')}</FieldLegend>
        <FieldGroup className='grid items-start gap-4 md:grid-cols-[1fr_auto_2fr]'>
          <label className='grid gap-2'>
            {t('Public channel name')}
            <Input
              value={rule.label ?? ''}
              maxLength={40}
              placeholder={`${t('Channel')} #${ch.id}`}
              onChange={(e) => edit({ label: e.target.value })}
            />
          </label>
          <label className='grid gap-2'>
            {t('Channel tariff (%)')}
            <RateInput
              label={t('Channel tariff (%)')}
              value={
                rule.default_scale === undefined
                  ? undefined
                  : Number(fmt(defaultScale * 100))
              }
              max={10000}
              hint='100'
              onChange={(v) =>
                edit({ default_scale: v === undefined ? undefined : v / 100 })
              }
            />
          </label>
          <p className='text-muted-foreground leading-6'>
            {t(
              'List price × tariff × group discount. Use 60 for 60% of list or 120 for a 20% markup. A model tariff or fixed price replaces the channel tariff.'
            )}
          </p>
        </FieldGroup>
      </FieldSet>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <Input
          className='max-w-xs'
          placeholder={t('Search models')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <span>
          {group} · #{ch.id} · {t('Channel tariff (%)')}{' '}
          {fmt(defaultScale * 100)}% × {t('Channel rate (%)')}{' '}
          {fmt(inherited * 100)}% = {fmt(defaultScale * inherited * 100)}%
        </span>
      </div>
      {group && (
        <StaticDataTable
          className='shrink-0 overflow-x-auto rounded-xl border'
          tableClassName='min-w-[980px]'
          data={models.filter((m) =>
            [m.model_name, vendor(m)].some((field) =>
              field.toLowerCase().includes(filter.trim().toLowerCase())
            )
          )}
          getRowKey={(m) => m.model_name}
          columns={[
            {
              id: 'model',
              header: t('Model'),
              cell: (m) => (
                <div>
                  <b className='block max-w-64 break-all whitespace-normal'>
                    {m.model_name}
                  </b>
                  <small className='text-muted-foreground'>
                    {vendor(m) && <>{vendor(m)} · </>}
                    {
                      {
                        token: t('Input / output per 1M tokens'),
                        request: t('Per request'),
                        variable: t('Usage rules'),
                      }[billingKind(m)]
                    }
                  </small>
                </div>
              ),
            },
            {
              id: 'list',
              header: t('List price (CNY)'),
              cell: (m) => (
                <span className='text-muted-foreground tabular-nums'>
                  {quote(m, 'list')}
                </span>
              ),
            },
            { id: 'base', header: t('Model tariff (%)'), cell: baseFields },
            {
              id: 'channel',
              header: t('Channel base price'),
              cell: (m) => (
                <span className='tabular-nums'>{quote(m, 'channel')}</span>
              ),
            },
            {
              id: 'rate',
              header: t('Model rate (%)'),
              cell: (m) => (
                <div>
                  <RateInput
                    label={`${m.model_name} ${t('Model rate (%)')}`}
                    value={
                      overrides[m.model_name] === undefined
                        ? undefined
                        : Number(fmt(rate(m) * 100))
                    }
                    hint={fmt(inherited * 100)}
                    onChange={(v) => discount(v, m.model_name)}
                  />
                  <small className='text-muted-foreground'>
                    {overrides[m.model_name] !== undefined
                      ? t('Override')
                      : t('Inherited')}
                  </small>
                </div>
              ),
            },
            {
              id: 'final',
              header: t('Final price (CNY)'),
              cell: (m) => (
                <div className='text-primary font-medium tabular-nums'>
                  {quote(m, 'final')}
                </div>
              ),
            },
            {
              id: 'reset',
              header: '',
              cell: (m) => (
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={
                    !rule.bases?.[m.model_name] && manual !== m.model_name
                  }
                  onClick={() => {
                    setManual(undefined)
                    update(m.model_name)
                  }}
                >
                  {t('Reset base price')}
                </Button>
              ),
            },
          ]}
        />
      )}
      {!models.length && <p>{t('No priced models on this channel.')}</p>}
      <div className='bg-background sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t py-3'>
        {bad && (
          <p role='alert' className='text-destructive'>
            {t('Invalid channel prices')}
          </p>
        )}
        <Button
          variant='outline'
          disabled={save.isPending}
          onClick={() => {
            setDraft(undefined)
            setManual(undefined)
            void client.invalidateQueries({ queryKey: ['channel-pricing'] })
          }}
        >
          {t('Cancel')}
        </Button>
        <Button
          disabled={!draft || bad || save.isPending}
          onClick={() => setConfirm(true)}
        >
          {t('Save changes')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`${t('Save changes')} · ${group} · #${ch.id} ${ch.name}`}
        desc={t(
          'Channel rates apply to all groups. Discounts apply to this group only. Affected models require a channel on every new request.'
        )}
        handleConfirm={() => save.mutate()}
        isLoading={save.isPending}
      />
    </div>
  )
}
