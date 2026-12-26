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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SlidersHorizontal, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import {
  getChannelPricing,
  saveChannelPricing,
} from '@/features/system-settings/api'
import {
  buildPassageChannels,
  resolveRuleMemberIds,
  sanitizeRuleForChannel,
} from '@/features/system-settings/models/channel-pricing-helpers'
import { getGroups } from '@/features/users/api'
import { canOpenOperation } from '@/lib/admin-permissions'
import { handleServerError } from '@/lib/handle-server-error'
import { requireServerSuccess } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { createChannel, getChannelDefaultBaseURLs } from '../../api'
import { CHANNEL_TYPES } from '../../constants'
import { channelsQueryKeys } from '../../lib'

const COMMON_CHINA_TYPES = [
  1, // OpenAI 兼容
  17, // 阿里百炼 / 通义
  45, // 火山方舟
  54, // 豆包
  43, // DeepSeek
  40, // 硅基流动
  25, // Moonshot Kimi
  26, // 智谱 GLM
  35, // MiniMax
  50, // 可灵 Kling
  51, // 即梦 Jimeng
  52, // Vidu
  14, // Anthropic
  24, // Gemini
] as const

const COMMON_PROTOCOL_LABELS: Record<number, string> = {
  1: 'OpenAI 兼容接口（通用中转 / 聚合）',
  17: '阿里云百炼 / 通义千问 (DashScope)',
  45: '字节火山方舟 (VolcEngine Ark)',
  54: '字节豆包 (Doubao)',
  43: 'DeepSeek 官方',
  40: '硅基流动 (SiliconFlow)',
  25: '月之暗面 Kimi (Moonshot)',
  26: '智谱清言 (Zhipu GLM)',
  35: 'MiniMax 稀宇海螺',
  50: '快手可灵视频 (Kling)',
  51: '即梦图像视频 (Jimeng)',
  52: '生数 Vidu 视频',
  14: 'Anthropic Claude',
  24: 'Google Gemini',
}

const COMMON_SET = new Set<number>(COMMON_CHINA_TYPES)

function parseModelList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,，;；]+/)
        .map((item) => item.trim())
        .filter(Boolean)
    ),
  ]
}

export function QuickChannelDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSwitchAdvanced: () => void
}) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.auth.user)
  const canOpenPricing = canOpenOperation(currentUser, 'pricing')

  const [name, setName] = useState('')
  const [type, setType] = useState(1)
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelsInput, setModelsInput] = useState('')
  const [targetPassageId, setTargetPassageId] = useState<number>(0)
  const [selectedGroups, setSelectedGroups] = useState<string[]>(['default'])
  const [priority, setPriority] = useState(0)
  const [weight, setWeight] = useState(1)

  const defaultBaseUrlsQuery = useQuery({
    queryKey: channelsQueryKeys.defaultBaseURLs(),
    queryFn: () => getChannelDefaultBaseURLs().catch(() => null),
    enabled: props.open,
    staleTime: 5 * 60 * 1000,
  })

  const groupsQuery = useQuery({
    queryKey: ['groups'],
    queryFn: async () => requireServerSuccess(await getGroups()),
    enabled: props.open,
    staleTime: 5 * 60 * 1000,
  })

  const pricingQuery = useQuery({
    queryKey: ['channel-pricing'],
    queryFn: getChannelPricing,
    enabled: props.open && canOpenPricing,
    staleTime: 30 * 1000,
  })

  const passages = useMemo(() => {
    if (!pricingQuery.data) return []
    return buildPassageChannels(
      pricingQuery.data.channels,
      pricingQuery.data.rules,
      {}
    ).passages
  }, [pricingQuery.data])

  const ruleMap = useMemo(() => {
    const map = new Map<
      number,
      NonNullable<typeof pricingQuery.data>['rules'][number]
    >()
    for (const r of pricingQuery.data?.rules ?? []) {
      map.set(r.channel_id, r)
    }
    return map
  }, [pricingQuery.data?.rules])

  const selectedPassage = useMemo(
    () => passages.find((p) => p.id === targetPassageId) ?? null,
    [passages, targetPassageId]
  )

  const suggestedModels = useMemo(() => {
    if (selectedPassage?.models?.length) {
      return selectedPassage.models.map((m) => m.model_name)
    }
    const all = new Set<string>()
    for (const p of passages) {
      for (const m of p.models ?? []) {
        all.add(m.model_name)
      }
    }
    return [...all].slice(0, 24)
  }, [selectedPassage, passages])

  const availableGroups = useMemo(() => {
    const list = groupsQuery.data?.data ?? ['default']
    return list.length > 0 ? list : ['default']
  }, [groupsQuery.data?.data])

  const otherTypes = useMemo(
    () =>
      Object.keys(CHANNEL_TYPES)
        .map(Number)
        .filter((id) => id > 0 && !COMMON_SET.has(id)),
    []
  )

  const parsedModels = useMemo(
    () => parseModelList(modelsInput),
    [modelsInput]
  )
  const keyLines = useMemo(
    () =>
      apiKey
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [apiKey]
  )
  const defaultUrlHint = defaultBaseUrlsQuery.data?.[type] ?? ''

  const toggleSuggestedModel = (modelName: string) => {
    const next = new Set(parsedModels)
    if (next.has(modelName)) next.delete(modelName)
    else next.add(modelName)
    setModelsInput([...next].join(', '))
  }

  const toggleGroup = (g: string) => {
    setSelectedGroups((prev) => {
      if (prev.includes(g)) {
        const rest = prev.filter((item) => item !== g)
        return rest.length > 0 ? rest : ['default']
      }
      return [...prev, g]
    })
  }

  const handleSelectPassage = (passageId: number) => {
    setTargetPassageId(passageId)
    if (passageId <= 0) return
    const found = passages.find((p) => p.id === passageId)
    if (!found) return
    const passageGroups = Object.keys(found.groups)
    if (passageGroups.length > 0) {
      setSelectedGroups(passageGroups)
    }
    if (!modelsInput.trim() && found.models?.length) {
      setModelsInput(found.models.map((m) => m.model_name).join(', '))
    }
  }

  const resetForm = () => {
    setName('')
    setType(1)
    setBaseUrl('')
    setApiKey('')
    setModelsInput('')
    setTargetPassageId(0)
    setSelectedGroups(['default'])
    setPriority(0)
    setWeight(1)
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const trimmedName = name.trim()
      if (!trimmedName || !keyLines.length || !parsedModels.length) {
        throw new Error(t('Please fill in channel name, API key, and models'))
      }
      const isMulti = keyLines.length > 1
      const res = await createChannel({
        mode: isMulti ? 'multi_to_single' : 'single',
        multi_key_mode: isMulti ? 'polling' : undefined,
        channel: {
          name: trimmedName,
          type,
          base_url: baseUrl.trim(),
          key: keyLines.join('\n'),
          models: parsedModels.join(','),
          group: selectedGroups.join(','),
          priority: Number.isFinite(priority) ? priority : 0,
          weight: Number.isFinite(weight) && weight > 0 ? weight : 1,
          status: 1,
        },
      })
      if (!res.success) {
        throw new Error(res.message || t('Failed to create channel'))
      }

      const createdIds = res.data?.ids ?? []
      let bundledIntoLabel = ''
      if (targetPassageId > 0 && createdIds.length > 0 && canOpenPricing) {
        const latestPricing = await getChannelPricing()
        const latestPassages = buildPassageChannels(
          latestPricing.channels,
          latestPricing.rules,
          {}
        ).passages
        const targetPassage = latestPassages.find(
          (p) => p.id === targetPassageId
        )
        if (targetPassage) {
          const existingRule = latestPricing.rules.find(
            (r) => r.channel_id === targetPassageId
          ) ?? { channel_id: targetPassageId }
          const mergedExtras = [
            ...resolveRuleMemberIds(existingRule, targetPassageId).filter(
              (id) => id !== targetPassageId
            ),
            ...createdIds,
          ]
          const uniqueExtras = [...new Set(mergedExtras)].sort((a, b) => a - b)
          const mergedChannel = {
            ...targetPassage,
            models: [
              ...(targetPassage.models ?? []),
              ...parsedModels
                .filter(
                  (mName) =>
                    !(targetPassage.models ?? []).some(
                      (m) => m.model_name === mName
                    )
                )
                .map((mName, idx) => ({
                  id: -1000 - idx,
                  model_name: mName,
                  quota_type: 0,
                  model_ratio: 1,
                  model_price: 0,
                  completion_ratio: 1,
                  enable_groups: selectedGroups,
                })),
            ],
          }
          const cleanRule = sanitizeRuleForChannel(
            {
              ...existingRule,
              channel_id: targetPassageId,
              channel_ids: [targetPassageId, ...uniqueExtras],
            },
            mergedChannel
          )
          await saveChannelPricing(cleanRule, latestPricing.revision)
          bundledIntoLabel =
            existingRule.label?.trim() || `#${targetPassage.id} ${targetPassage.name}`
        }
      }
      return { bundledIntoLabel }
    },
    onSuccess: async ({ bundledIntoLabel }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: channelsQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['channel-pricing'] }),
        queryClient.invalidateQueries({ queryKey: ['pricing'] }),
      ])
      if (bundledIntoLabel) {
        toast.success(
          t(
            'Upstream channel created and bundled into passage "{{passage}}"',
            { passage: bundledIntoLabel }
          )
        )
      } else {
        toast.success(t('Upstream channel created and enabled'))
      }
      resetForm()
      props.onOpenChange(false)
    },
    onError: (error) => handleServerError(error),
  })

  const canSubmit =
    Boolean(name.trim()) &&
    keyLines.length > 0 &&
    parsedModels.length > 0 &&
    !createMutation.isPending

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      contentClassName='sm:max-w-2xl'
      title={t('Quick add upstream provider')}
      description={t(
        'One-screen simplified table form: enter provider protocol, API key, models, and optionally bundle directly into an existing passage.'
      )}
      footer={
        <div className='flex w-full items-center justify-between gap-3'>
          <button
            type='button'
            className='text-muted-foreground hover:text-primary inline-flex items-center gap-1.5 text-xs font-medium transition-colors'
            onClick={() => {
              props.onOpenChange(false)
              props.onSwitchAdvanced()
            }}
          >
            <SlidersHorizontal className='size-3.5' />
            <span>{t('Switch to full advanced configuration drawer')}</span>
          </button>
          <div className='flex shrink-0 items-center gap-2'>
            <Button
              type='button'
              variant='outline'
              onClick={() => props.onOpenChange(false)}
            >
              {t('Cancel')}
            </Button>
            <Button
              type='button'
              disabled={!canSubmit}
              onClick={() => createMutation.mutate()}
            >
              <Zap data-icon='inline-start' />
              {t('Create & enable upstream')}
            </Button>
          </div>
        </div>
      }
    >
      <div className='overflow-hidden rounded-xl border text-[13px]'>
        <table className='w-full border-collapse'>
          <tbody>
            <tr className='border-b'>
              <th className='bg-muted/40 w-36 border-r px-3.5 py-2.5 text-left font-medium'>
                {t('Provider remark name')} *
              </th>
              <td className='px-3.5 py-2.5'>
                <Input
                  aria-label={t('Provider remark name')}
                  className='h-8 text-[13px]'
                  placeholder={t('e.g. Bailian-Main or YikeAI-Backup')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </td>
            </tr>

            <tr className='border-b'>
              <th className='bg-muted/40 border-r px-3.5 py-2.5 text-left font-medium'>
                {t('Protocol type')} *
              </th>
              <td className='px-3.5 py-2.5'>
                <NativeSelect
                  aria-label={t('Protocol type')}
                  className='w-full text-[13px]'
                  value={type}
                  onChange={(e) => setType(Number(e.target.value))}
                >
                  <NativeSelectOptGroup
                    label={t('Common domestic & OpenAI-compatible')}
                  >
                    {COMMON_CHINA_TYPES.map((typeId) => (
                      <NativeSelectOption key={typeId} value={typeId}>
                        {COMMON_PROTOCOL_LABELS[typeId] ??
                          t(
                            CHANNEL_TYPES[
                              typeId as keyof typeof CHANNEL_TYPES
                            ] ?? 'OpenAI'
                          )}{' '}
                        (#{typeId})
                      </NativeSelectOption>
                    ))}
                  </NativeSelectOptGroup>
                  <NativeSelectOptGroup label={t('Other protocols')}>
                    {otherTypes.map((typeId) => (
                      <NativeSelectOption key={typeId} value={typeId}>
                        {t(
                          CHANNEL_TYPES[typeId as keyof typeof CHANNEL_TYPES] ??
                            String(typeId)
                        )}{' '}
                        (#{typeId})
                      </NativeSelectOption>
                    ))}
                  </NativeSelectOptGroup>
                </NativeSelect>
              </td>
            </tr>

            {canOpenPricing && passages.length > 0 && (
              <tr className='border-b'>
                <th className='bg-muted/40 border-r px-3 py-2.5 text-left font-medium'>
                  {t('Assign to passage')}
                </th>
                <td className='space-y-1 px-3 py-2'>
                  <NativeSelect
                    aria-label={t('Assign to passage')}
                    className='w-full text-xs'
                    value={targetPassageId}
                    onChange={(e) =>
                      handleSelectPassage(Number(e.target.value))
                    }
                  >
                    <NativeSelectOption value={0}>
                      {t('Create as standalone new passage')}
                    </NativeSelectOption>
                    {passages.map((p) => {
                      const label =
                        ruleMap.get(p.id)?.label?.trim() || p.name
                      return (
                        <NativeSelectOption key={p.id} value={p.id}>
                          #{p.id} {label} (
                          {t('{{count}} models', {
                            count: p.models?.length ?? 0,
                          })}
                          )
                        </NativeSelectOption>
                      )
                    })}
                  </NativeSelect>
                  <p className='text-muted-foreground text-[11px]'>
                    {t(
                      'Bundling into an existing passage shares that passage’s unified public name and user-group discount prices.'
                    )}
                  </p>
                </td>
              </tr>
            )}

            <tr className='border-b'>
              <th className='bg-muted/40 border-r px-3 py-2.5 text-left font-medium'>
                {t('Upstream Base URL')}
              </th>
              <td className='px-3 py-2'>
                <Input
                  aria-label={t('Upstream Base URL')}
                  className='h-8 font-mono text-xs'
                  placeholder={
                    defaultUrlHint || 'https://api.example.com'
                  }
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </td>
            </tr>

            <tr className='border-b'>
              <th className='bg-muted/40 border-r px-3 py-2.5 text-left align-top font-medium'>
                <div>{t('API Key')} *</div>
                {keyLines.length > 1 && (
                  <Badge variant='secondary' className='mt-1 text-[10px]'>
                    {t('{{count}} keys polling', { count: keyLines.length })}
                  </Badge>
                )}
              </th>
              <td className='px-3 py-2'>
                <Textarea
                  aria-label={t('API Key')}
                  rows={2}
                  className='font-mono text-xs'
                  placeholder={t(
                    'Paste API key (supports multiple keys, one per line for automatic round-robin)'
                  )}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </td>
            </tr>

            <tr className='border-b'>
              <th className='bg-muted/40 border-r px-3 py-2.5 text-left align-top font-medium'>
                <div>{t('Supported models')} *</div>
                <div className='text-muted-foreground mt-0.5 text-[10px] font-normal'>
                  {t('Selected: {{count}}', { count: parsedModels.length })}
                </div>
              </th>
              <td className='space-y-2 px-3 py-2'>
                <Textarea
                  aria-label={t('Supported models')}
                  rows={2}
                  className='font-mono text-xs'
                  placeholder={t(
                    'Comma or space separated standard model names, e.g. deepseek-v3, qwen-max'
                  )}
                  value={modelsInput}
                  onChange={(e) => setModelsInput(e.target.value)}
                />
                {suggestedModels.length > 0 && (
                  <div className='space-y-1'>
                    <div className='flex items-center justify-between'>
                      <span className='text-muted-foreground text-[11px]'>
                        {selectedPassage
                          ? t('Quick pick from target passage models:')
                          : t('Quick pick from existing platform models:')}
                      </span>
                      <button
                        type='button'
                        className='text-primary text-[11px] hover:underline'
                        onClick={() =>
                          setModelsInput(
                            [
                              ...new Set([
                                ...parsedModels,
                                ...suggestedModels,
                              ]),
                            ].join(', ')
                          )
                        }
                      >
                        {t('Select all listed')}
                      </button>
                    </div>
                    <div className='flex max-h-24 flex-wrap gap-1 overflow-y-auto'>
                      {suggestedModels.map((m) => {
                        const active = parsedModels.includes(m)
                        return (
                          <button
                            key={m}
                            type='button'
                            onClick={() => toggleSuggestedModel(m)}
                            className={cn(
                              'rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors',
                              active
                                ? 'border-primary bg-primary/10 text-primary font-semibold'
                                : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                            )}
                          >
                            {m}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </td>
            </tr>

            <tr>
              <th className='bg-muted/40 border-r px-3 py-2.5 text-left font-medium'>
                {t('Groups & priority')}
              </th>
              <td className='px-3 py-2'>
                <div className='flex flex-wrap items-center justify-between gap-3'>
                  <div className='flex flex-wrap items-center gap-1'>
                    {availableGroups.map((g) => {
                      const checked = selectedGroups.includes(g)
                      return (
                        <button
                          key={g}
                          type='button'
                          onClick={() => toggleGroup(g)}
                          className={cn(
                            'rounded border px-2 py-0.5 text-[11px] transition-colors',
                            checked
                              ? 'border-primary bg-primary/10 text-primary font-semibold'
                              : 'border-border text-muted-foreground hover:bg-muted'
                          )}
                        >
                          {g}
                        </button>
                      )
                    })}
                  </div>
                  <div className='flex items-center gap-2'>
                    <label className='text-muted-foreground flex items-center gap-1'>
                      <span>{t('Priority')}</span>
                      <Input
                        aria-label={t('Priority')}
                        type='number'
                        className='h-8 w-20 px-2 text-[13px] tabular-nums'
                        value={priority}
                        onChange={(e) =>
                          setPriority(
                            Number.isFinite(e.target.valueAsNumber)
                              ? e.target.valueAsNumber
                              : 0
                          )
                        }
                      />
                    </label>
                    <label className='text-muted-foreground flex items-center gap-1'>
                      <span>{t('Weight')}</span>
                      <Input
                        aria-label={t('Weight')}
                        type='number'
                        min={1}
                        className='h-8 w-20 px-2 text-[13px] tabular-nums'
                        value={weight}
                        onChange={(e) =>
                          setWeight(
                            Number.isFinite(e.target.valueAsNumber)
                              ? e.target.valueAsNumber
                              : 1
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}
