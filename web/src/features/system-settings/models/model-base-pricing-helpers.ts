import type {
  ModelPricingConfig,
  ModelPricingEntry,
} from '@/features/model-pricing/api'
import {
  PRICING_KEYS,
  pricingValuesByModel,
  type PricingOptions,
  type PricingValues,
} from '@/features/model-pricing/pricing'
import { splitPluginBillingExprKey } from '@/features/pricing/lib/plugin-pricing'
import { tryParseVisualConfig } from '@/features/pricing/lib/tier-expr'
import type { BillingUsageSchema, PricingModel } from '@/features/pricing/types'

import type { ChannelPricingChannel } from '../api'

export type BaseSheetCategory =
  | 'unset'
  | 'video-second'
  | 'video-token'
  | 'image-request'
  | 'text-token'
  | 'custom-expr'

export type BoundChannelBadge = {
  id: number
  name: string
  status: number
}

export type ModelBaseRowDraft = {
  modelName: string
  category: BaseSheetCategory
  // video-second
  secMode: 'flat' | 'tiered'
  flatSec?: number
  flatInputSec?: number
  videoInputImg?: number
  res480?: number
  res720?: number
  res1080?: number
  res4k?: number
  res4kHdr?: number
  in480?: number
  in720?: number
  in1080?: number
  in4k?: number
  in4kHdr?: number
  // video-token (CNY per 1M tokens)
  tok480Text?: number
  tok480Vid?: number
  tok720Text?: number
  tok720Vid?: number
  tok1080Text?: number
  tok1080Vid?: number
  tok4kText?: number
  tok4kVid?: number
  // image-request
  unitKind: 'image' | 'request'
  unitPrice?: number
  inputImagePrice?: number
  // text-token (CNY per 1M tokens)
  tokenStorage: 'expr' | 'ratio'
  inputPer1M?: number
  outputPer1M?: number
  cachePer1M?: number
  // summary fallback for custom expressions
  customExprSummary?: string
}

export type ParsedModelBaseItem = {
  modelName: string
  channels: BoundChannelBadge[]
  isLiveChannel: boolean
  hasAnyChannel: boolean
  baseline: ModelBaseRowDraft
}

export const fmtPriceNum = (n: number) => Number(n.toFixed(9)).toString()

function parseVideoSecondExpr(expr: string): Partial<ModelBaseRowDraft> | null {
  if (!/u\("(?:output_)?seconds"\)/.test(expr) || expr.includes('u("tokens")')) {
    return null
  }
  // Check flat: tier("...", u("seconds") * X (+ u("input_seconds") * Y))
  const flatMatch = expr.match(
    /^tier\("[^"]*",\s*((?:u\("[^"]+"\)|[^)])+)\)$/
  )
  if (flatMatch && !expr.includes('u("resolution")')) {
    const body = flatMatch[1]
    const outMatch = body.match(
      /u\("(?:output_)?seconds"\)\s*\*\s*([\d.eE+-]+)/
    )
    const inMatch = body.match(
      /u\("input_(?:video_)?seconds"\)\s*\*\s*([\d.eE+-]+)/
    )
    const imgMatch = body.match(/u\("input_images"\)\s*\*\s*([\d.eE+-]+)/)
    if (!outMatch) return null
    return {
      category: 'video-second',
      secMode: 'flat',
      flatSec: Number(outMatch[1]),
      flatInputSec: inMatch ? Number(inMatch[1]) : undefined,
      videoInputImg: imgMatch ? Number(imgMatch[1]) : undefined,
    }
  }

  // Resolution-tiered per-second
  const tierRegex =
    /(?:u\("resolution"\)\s*==\s*"([^"]+)"\s*\?\s*)?tier\("([^"]+)",\s*((?:u\("[^"]+"\)|[^)])+)\)/g
  let m: RegExpExecArray | null
  const draft: Partial<ModelBaseRowDraft> = {
    category: 'video-second',
    secMode: 'tiered',
  }
  let matched = 0
  while ((m = tierRegex.exec(expr)) !== null) {
    const resRaw = (m[1] || m[2]).toUpperCase()
    const body = m[3]
    const outMatch = body.match(
      /u\("(?:output_)?seconds"\)\s*\*\s*([\d.eE+-]+)/
    )
    const inMatch = body.match(
      /u\("input_(?:video_)?seconds"\)\s*\*\s*([\d.eE+-]+)/
    )
    const imgMatch = body.match(/u\("input_images"\)\s*\*\s*([\d.eE+-]+)/)
    if (!outMatch) return null
    const outVal = Number(outMatch[1])
    const inVal = inMatch ? Number(inMatch[1]) : undefined
    if (imgMatch && draft.videoInputImg === undefined) {
      draft.videoInputImg = Number(imgMatch[1])
    }
    if (resRaw.includes('4K') && resRaw.includes('HDR')) {
      draft.res4kHdr = outVal
      draft.in4kHdr = inVal
      matched += 1
    } else if (resRaw.includes('4K')) {
      draft.res4k = outVal
      draft.in4k = inVal
      matched += 1
    } else if (resRaw.includes('480')) {
      draft.res480 = outVal
      draft.in480 = inVal
      matched += 1
    } else if (resRaw.includes('720')) {
      draft.res720 = outVal
      draft.in720 = inVal
      matched += 1
    } else if (resRaw.includes('1080')) {
      draft.res1080 = outVal
      draft.in1080 = inVal
      matched += 1
    }
  }
  return matched > 0 ? draft : null
}

function parseVideoTokenExpr(expr: string): Partial<ModelBaseRowDraft> | null {
  if (!expr.includes('u("tokens")') || !expr.includes('1000000')) return null
  const draft: Partial<ModelBaseRowDraft> = {
    category: 'video-token',
  }
  const branchRe =
    /(?:u\("resolution"\)\s*==\s*"([^"]+)"\s*&&\s*u\("video_input"\)\s*==\s*(?:"([^"]+)"|(true|false))\s*\?\s*)?tier\("([^"]+)",\s*u\("tokens"\)\s*\*\s*([\d.eE+-]+)\s*\/\s*1000000\)/g
  let m: RegExpExecArray | null
  let count = 0
  while ((m = branchRe.exec(expr)) !== null) {
    const resHint = (m[1] || m[4]).toLowerCase()
    const vidStr = m[2]
    const vidBool = m[3]
    const labelHint = m[4].toLowerCase()
    const rate = Number(m[5])

    let isVideo = false
    if (vidStr !== undefined) isVideo = vidStr === 'video'
    else if (vidBool !== undefined) isVideo = vidBool === 'true'
    else isVideo = labelHint.includes('video')

    if (resHint.includes('480')) {
      if (isVideo) draft.tok480Vid = rate
      else draft.tok480Text = rate
      count += 1
    } else if (resHint.includes('720')) {
      if (isVideo) draft.tok720Vid = rate
      else draft.tok720Text = rate
      count += 1
    } else if (resHint.includes('1080')) {
      if (isVideo) draft.tok1080Vid = rate
      else draft.tok1080Text = rate
      count += 1
    } else if (resHint.includes('4k')) {
      if (isVideo) draft.tok4kVid = rate
      else draft.tok4kText = rate
      count += 1
    }
  }
  return count > 0 ? draft : null
}

function parseImageExpr(expr: string): Partial<ModelBaseRowDraft> | null {
  if (!/u\("(?:image_count|images)"\)/.test(expr)) return null
  const flatMatch = expr.match(
    /^tier\("[^"]*",\s*((?:u\("[^"]+"\)|[^)])+)\)$/
  )
  if (!flatMatch) return null
  const body = flatMatch[1]
  const outMatch = body.match(
    /u\("(?:image_count|images)"\)\s*\*\s*([\d.eE+-]+)/
  )
  if (!outMatch) return null
  const inMatch = body.match(/u\("input_images"\)\s*\*\s*([\d.eE+-]+)/)
  return {
    category: 'image-request',
    unitKind: 'image',
    unitPrice: Number(outMatch[1]),
    inputImagePrice: inMatch ? Number(inMatch[1]) : undefined,
  }
}

function createEmptyDraft(
  modelName: string,
  category: BaseSheetCategory = 'unset'
): ModelBaseRowDraft {
  return {
    modelName,
    category,
    secMode: 'tiered',
    unitKind: 'request',
    tokenStorage: 'expr',
  }
}

export function parseModelBaseItems(
  config: ModelPricingConfig,
  channels: ChannelPricingChannel[],
  exchangeRate = 1
): ParsedModelBaseItem[] {
  const rate = exchangeRate > 0 ? exchangeRate : 1
  const channelMap = new Map<string, BoundChannelBadge[]>()
  for (const ch of channels) {
    for (const m of ch.models ?? []) {
      const list = channelMap.get(m.model_name) ?? []
      if (!list.some((x) => x.id === ch.id)) {
        list.push({ id: ch.id, name: ch.name, status: ch.status })
      }
      channelMap.set(m.model_name, list)
    }
  }

  const valuesByModel = pricingValuesByModel(config.options)
  const entryByName = new Map<string, ModelPricingEntry>()
  for (const entry of config.entries) {
    entryByName.set(entry.model_name, entry)
  }

  const allNames = new Set<string>([
    ...channelMap.keys(),
    ...valuesByModel.keys(),
  ])

  const items: ParsedModelBaseItem[] = []
  for (const modelName of allNames) {
    const bound = channelMap.get(modelName) ?? []
    const isLiveChannel = bound.some((c) => c.status === 1)
    const hasAnyChannel = bound.length > 0
    const vals: PricingValues = valuesByModel.get(modelName) ?? {}
    const entry = entryByName.get(modelName)

    const billingMode = vals['billing_setting.billing_mode']
    const modelExpr =
      billingMode === 'tiered_expr'
        ? String(vals['billing_setting.billing_expr'] ?? '').trim()
        : ''
    const pluginMap = vals['billing_setting.plugin_billing_expr'] ?? {}
    const firstPluginExpr = Object.values(pluginMap)[0]?.trim() ?? ''
    const primaryExpr = modelExpr || firstPluginExpr

    let draft: ModelBaseRowDraft = createEmptyDraft(modelName, 'unset')

    if (primaryExpr) {
      const vidSec = parseVideoSecondExpr(primaryExpr)
      const vidTok = !vidSec ? parseVideoTokenExpr(primaryExpr) : null
      const img = !vidSec && !vidTok ? parseImageExpr(primaryExpr) : null
      const visual =
        !vidSec && !vidTok && !img ? tryParseVisualConfig(primaryExpr) : null

      if (vidSec) {
        draft = { ...draft, ...vidSec, category: 'video-second' }
      } else if (vidTok) {
        draft = { ...draft, ...vidTok, category: 'video-token' }
      } else if (img) {
        draft = { ...draft, ...img, category: 'image-request' }
      } else if (
        visual &&
        visual.tiers.length === 1 &&
        visual.tiers[0].conditions.length === 0 &&
        visual.tiers[0].billing_unit !== 'request'
      ) {
        const t0 = visual.tiers[0]
        draft = {
          ...draft,
          category: 'text-token',
          tokenStorage: 'expr',
          inputPer1M: Number(fmtPriceNum(t0.input_unit_cost * rate)),
          outputPer1M: Number(fmtPriceNum(t0.output_unit_cost * rate)),
          cachePer1M:
            t0.cache_read_unit_cost && t0.cache_read_unit_cost > 0
              ? Number(fmtPriceNum(t0.cache_read_unit_cost * rate))
              : undefined,
        }
      } else {
        draft = {
          ...draft,
          category: 'custom-expr',
          customExprSummary: primaryExpr,
        }
      }
    } else if (vals.ModelPrice !== undefined) {
      draft = {
        ...draft,
        category: 'image-request',
        unitKind: 'request',
        unitPrice: Number(fmtPriceNum(Number(vals.ModelPrice) * rate)),
      }
    } else if (vals.ModelRatio !== undefined) {
      const ratioNum = Number(vals.ModelRatio)
      const compNum =
        vals.CompletionRatio !== undefined ? Number(vals.CompletionRatio) : 1
      const cacheNum =
        vals.CacheRatio !== undefined ? Number(vals.CacheRatio) : undefined
      const inCny = ratioNum * 2 * rate
      draft = {
        ...draft,
        category: 'text-token',
        tokenStorage: 'ratio',
        inputPer1M: Number(fmtPriceNum(inCny)),
        outputPer1M: Number(fmtPriceNum(inCny * compNum)),
        cachePer1M:
          cacheNum !== undefined
            ? Number(fmtPriceNum(inCny * cacheNum))
            : undefined,
      }
    } else if (entry?.plugin_variants?.length || entry?.usage_schema) {
      draft = createEmptyDraft(modelName, 'unset')
    }

    items.push({
      modelName,
      channels: bound,
      isLiveChannel,
      hasAnyChannel,
      baseline: draft,
    })
  }

  return items.sort((a, b) => {
    if (a.isLiveChannel !== b.isLiveChannel) return a.isLiveChannel ? -1 : 1
    if (a.hasAnyChannel !== b.hasAnyChannel) return a.hasAnyChannel ? -1 : 1
    return a.modelName.localeCompare(b.modelName)
  })
}

function buildVideoSecondExprForTarget(
  row: ModelBaseRowDraft,
  existingExpr?: string,
  schema?: BillingUsageSchema
) {
  const outVar =
    existingExpr?.includes('u("output_seconds")') ||
    (schema && 'output_seconds' in schema && !('seconds' in schema))
      ? 'output_seconds'
      : 'seconds'

  let inVar: string | null = null
  if (
    existingExpr?.includes('u("input_video_seconds")') ||
    (schema && 'input_video_seconds' in schema)
  ) {
    inVar = 'input_video_seconds'
  } else if (
    existingExpr?.includes('u("input_seconds")') ||
    (schema && 'input_seconds' in schema) ||
    !schema
  ) {
    inVar = 'input_seconds'
  }

  const hasInImages = Boolean(
    existingExpr?.includes('u("input_images")') ||
      (schema && 'input_images' in schema) ||
      !schema
  )

  const isLower =
    schema?.resolution?.enum?.includes('480p') ??
    Boolean(existingExpr?.includes('"480p"') || existingExpr?.includes('"720p"'))

  if (row.secMode === 'flat') {
    const outRate = fmtPriceNum(row.flatSec ?? 0)
    const parts = [`u("${outVar}") * ${outRate}`]
    if (inVar && row.flatInputSec !== undefined && row.flatInputSec > 0) {
      parts.push(`u("${inVar}") * ${fmtPriceNum(row.flatInputSec)}`)
    }
    if (
      hasInImages &&
      row.videoInputImg !== undefined &&
      row.videoInputImg > 0
    ) {
      parts.push(`u("input_images") * ${fmtPriceNum(row.videoInputImg)}`)
    }
    return `tier("base", ${parts.join(' + ')})`
  }

  const allowedRes = schema?.resolution?.enum
  const allowTier = (label: string) =>
    !allowedRes || allowedRes.includes(label)

  const specs: Array<[string, number | undefined, number | undefined]> = [
    [isLower ? '480p' : '480P', row.res480, row.in480],
    [isLower ? '720p' : '720P', row.res720, row.in720],
    [isLower ? '1080p' : '1080P', row.res1080, row.in1080],
    [isLower ? '4k' : '4K', row.res4k, row.in4k],
    ['4K HDR', row.res4kHdr, row.in4kHdr],
  ]
  const active = specs.filter(
    ([label, outVal]) => outVal !== undefined && allowTier(label)
  )
  if (active.length === 0) {
    return `tier("base", u("${outVar}") * 0)`
  }

  return active
    .map(([label, outVal, inVal], idx) => {
      const terms = [`u("${outVar}") * ${fmtPriceNum(outVal ?? 0)}`]
      if (inVar && inVal !== undefined && inVal > 0) {
        terms.push(`u("${inVar}") * ${fmtPriceNum(inVal)}`)
      }
      if (
        hasInImages &&
        row.videoInputImg !== undefined &&
        row.videoInputImg > 0
      ) {
        terms.push(`u("input_images") * ${fmtPriceNum(row.videoInputImg)}`)
      }
      const tierCall = `tier("${label}", ${terms.join(' + ')})`
      if (idx === active.length - 1) return tierCall
      return `u("resolution") == "${label}" ? ${tierCall}`
    })
    .join(' : ')
}

function buildVideoTokenExprForTarget(
  row: ModelBaseRowDraft,
  existingExpr?: string,
  schema?: BillingUsageSchema
) {
  const isBoolVideo =
    schema?.video_input?.type === 'boolean' ||
    (existingExpr
      ? /u\("video_input"\)\s*==\s*(?:true|false)/.test(existingExpr)
      : false)

  const isLower =
    schema?.resolution?.enum?.includes('480p') ??
    (existingExpr
      ? existingExpr.includes('"480p"') || existingExpr.includes('"720p"')
      : !isBoolVideo)

  const groups: Array<[string, number | undefined, number | undefined]> = [
    [isLower ? '480p' : '480P', row.tok480Text, row.tok480Vid],
    [isLower ? '720p' : '720P', row.tok720Text, row.tok720Vid],
    [isLower ? '1080p' : '1080P', row.tok1080Text, row.tok1080Vid],
    [isLower ? '4k' : '4K', row.tok4kText, row.tok4kVid],
  ]

  const branches: Array<{ cond: string; body: string }> = []
  for (const [res, textVal, vidVal] of groups) {
    if (textVal === undefined && vidVal === undefined) continue
    const tRate = fmtPriceNum(textVal ?? vidVal ?? 0)
    const vRate = fmtPriceNum(vidVal ?? textVal ?? 0)
    if (isBoolVideo) {
      branches.push({
        cond: `u("resolution") == "${res}" && u("video_input") == false`,
        body: `tier("${res}-text", u("tokens") * ${tRate} / 1000000)`,
      })
      branches.push({
        cond: `u("resolution") == "${res}" && u("video_input") == true`,
        body: `tier("${res}-video", u("tokens") * ${vRate} / 1000000)`,
      })
    } else {
      branches.push({
        cond: `u("resolution") == "${res}" && u("video_input") == "none"`,
        body: `tier("${res}·none", u("tokens") * ${tRate} / 1000000)`,
      })
      branches.push({
        cond: `u("resolution") == "${res}" && u("video_input") == "video"`,
        body: `tier("${res}·video", u("tokens") * ${vRate} / 1000000)`,
      })
    }
  }

  if (branches.length === 0) {
    return 'tier("base", u("tokens") * 0 / 1000000)'
  }

  return branches
    .map((b, idx) =>
      idx === branches.length - 1 ? b.body : `${b.cond} ? ${b.body}`
    )
    .join(' : ')
}

function buildImageExprForTarget(
  row: ModelBaseRowDraft,
  existingExpr?: string,
  schema?: BillingUsageSchema
) {
  const imgVar =
    existingExpr?.includes('u("images")') ||
    (schema && 'images' in schema && !('image_count' in schema))
      ? 'images'
      : 'image_count'

  const hasInImages =
    existingExpr?.includes('u("input_images")') ||
    !schema ||
    'input_images' in schema

  const terms = [`u("${imgVar}") * ${fmtPriceNum(row.unitPrice ?? 0)}`]
  if (
    hasInImages &&
    row.inputImagePrice !== undefined &&
    row.inputImagePrice > 0
  ) {
    terms.push(`u("input_images") * ${fmtPriceNum(row.inputImagePrice)}`)
  }
  return `tier("base", ${terms.join(' + ')})`
}

export function isModelBaseDraftInvalid(row: ModelBaseRowDraft): boolean {
  const badNum = (v?: number) =>
    v !== undefined && (!Number.isFinite(v) || v < 0 || v > 1e8)

  if (row.category === 'unset' || row.category === 'custom-expr') return true

  if (row.category === 'video-second') {
    if (row.secMode === 'flat') {
      return (
        row.flatSec === undefined ||
        badNum(row.flatSec) ||
        badNum(row.flatInputSec) ||
        badNum(row.videoInputImg)
      )
    }
    const hasAnyRes =
      row.res480 !== undefined ||
      row.res720 !== undefined ||
      row.res1080 !== undefined ||
      row.res4k !== undefined ||
      row.res4kHdr !== undefined
    return (
      !hasAnyRes ||
      [
        row.res480,
        row.res720,
        row.res1080,
        row.res4k,
        row.res4kHdr,
        row.in480,
        row.in720,
        row.in1080,
        row.in4k,
        row.in4kHdr,
        row.videoInputImg,
      ].some(badNum)
    )
  }

  if (row.category === 'video-token') {
    const vals = [
      row.tok480Text,
      row.tok480Vid,
      row.tok720Text,
      row.tok720Vid,
      row.tok1080Text,
      row.tok1080Vid,
      row.tok4kText,
      row.tok4kVid,
    ]
    return vals.every((v) => v === undefined) || vals.some(badNum)
  }

  if (row.category === 'image-request') {
    return (
      row.unitPrice === undefined ||
      badNum(row.unitPrice) ||
      badNum(row.inputImagePrice)
    )
  }

  if (row.category === 'text-token') {
    return (
      row.inputPer1M === undefined ||
      row.outputPer1M === undefined ||
      badNum(row.inputPer1M) ||
      badNum(row.outputPer1M) ||
      badNum(row.cachePer1M)
    )
  }

  return false
}

export function summarizeModelBaseDraft(row: ModelBaseRowDraft): string {
  if (row.category === 'video-second') {
    if (row.secMode === 'flat') {
      const extras: string[] = []
      if (row.flatInputSec) extras.push(`+¥${fmtPriceNum(row.flatInputSec)}/s`)
      if (row.videoInputImg) {
        extras.push(`+¥${fmtPriceNum(row.videoInputImg)}/img`)
      }
      const base = `¥${fmtPriceNum(row.flatSec ?? 0)}/s`
      return extras.length > 0 ? `${base} (${extras.join(' · ')})` : base
    }
    const parts: string[] = []
    if (row.res480 !== undefined) parts.push(`480P ¥${fmtPriceNum(row.res480)}/s`)
    if (row.res720 !== undefined) parts.push(`720P ¥${fmtPriceNum(row.res720)}/s`)
    if (row.res1080 !== undefined) {
      parts.push(`1080P ¥${fmtPriceNum(row.res1080)}/s`)
    }
    if (row.res4k !== undefined) parts.push(`4K ¥${fmtPriceNum(row.res4k)}/s`)
    if (row.res4kHdr !== undefined) {
      parts.push(`4K HDR ¥${fmtPriceNum(row.res4kHdr)}/s`)
    }
    return parts.join(' · ')
  }
  if (row.category === 'video-token') {
    const parts: string[] = []
    if (row.tok480Text !== undefined || row.tok480Vid !== undefined) {
      parts.push(
        `480P ¥${fmtPriceNum(row.tok480Text ?? 0)}/¥${fmtPriceNum(row.tok480Vid ?? 0)}`
      )
    }
    if (row.tok720Text !== undefined || row.tok720Vid !== undefined) {
      parts.push(
        `720P ¥${fmtPriceNum(row.tok720Text ?? 0)}/¥${fmtPriceNum(row.tok720Vid ?? 0)}`
      )
    }
    if (row.tok1080Text !== undefined || row.tok1080Vid !== undefined) {
      parts.push(
        `1080P ¥${fmtPriceNum(row.tok1080Text ?? 0)}/¥${fmtPriceNum(row.tok1080Vid ?? 0)}`
      )
    }
    if (row.tok4kText !== undefined || row.tok4kVid !== undefined) {
      parts.push(
        `4K ¥${fmtPriceNum(row.tok4kText ?? 0)}/¥${fmtPriceNum(row.tok4kVid ?? 0)}`
      )
    }
    return `${parts.join(' · ')} / 1M`
  }
  if (row.category === 'image-request') {
    const unit = row.unitKind === 'image' ? 'img' : 'req'
    const base = `¥${fmtPriceNum(row.unitPrice ?? 0)}/${unit}`
    return row.unitKind === 'image' && row.inputImagePrice
      ? `${base} (+¥${fmtPriceNum(row.inputImagePrice)})`
      : base
  }
  if (row.category === 'text-token') {
    const base = `¥${fmtPriceNum(row.inputPer1M ?? 0)} / ¥${fmtPriceNum(row.outputPer1M ?? 0)}`
    return row.cachePer1M !== undefined
      ? `${base} (cache ¥${fmtPriceNum(row.cachePer1M)})`
      : base
  }
  return '—'
}

export function applyBaseRowDraftsToOptions(
  config: ModelPricingConfig,
  drafts: Record<string, ModelBaseRowDraft>,
  exchangeRate = 1
): PricingOptions {
  const rate = exchangeRate > 0 ? exchangeRate : 1
  const entryByName = new Map<string, ModelPricingEntry>()
  for (const entry of config.entries) entryByName.set(entry.model_name, entry)

  const maps: Record<string, Record<string, unknown>> = {}
  for (const key of PRICING_KEYS) {
    maps[key] = JSON.parse(config.options[key] ?? '{}') as Record<
      string,
      unknown
    >
  }

  for (const [name, row] of Object.entries(drafts)) {
    const entry = entryByName.get(name)
    const pluginMap = maps['billing_setting.plugin_billing_expr'] as Record<
      string,
      string
    >
    const existingPlugins: string[] = []
    for (const fullKey of Object.keys(pluginMap)) {
      const split = splitPluginBillingExprKey(fullKey)
      if (split?.[1] === name) existingPlugins.push(split[0])
    }

    const activeVariants =
      entry?.plugin_variants?.filter((v) => !v.stale) ?? []
    const variantByKey = new Map(activeVariants.map((v) => [v.plugin_key, v]))

    if (
      row.category === 'video-second' ||
      row.category === 'video-token' ||
      (row.category === 'image-request' && row.unitKind === 'image')
    ) {
      const buildExpr = (existingExpr?: string, schema?: BillingUsageSchema) => {
        if (row.category === 'video-second') {
          return buildVideoSecondExprForTarget(row, existingExpr, schema)
        }
        if (row.category === 'video-token') {
          return buildVideoTokenExprForTarget(row, existingExpr, schema)
        }
        return buildImageExprForTarget(row, existingExpr, schema)
      }

      const targetPlugins =
        existingPlugins.length > 0
          ? existingPlugins
          : activeVariants.map((v) => v.plugin_key)

      for (const pKey of targetPlugins) {
        const full = `${pKey}::${name}`
        const prevExpr = pluginMap[full]
        const schema = variantByKey.get(pKey)?.usage_schema
        pluginMap[full] = buildExpr(prevExpr, schema)
      }

      const hadModelExpr =
        maps['billing_setting.billing_mode'][name] === 'tiered_expr'
      if (hadModelExpr || Boolean(entry?.usage_schema) || targetPlugins.length === 0) {
        const prevModelExpr =
          typeof maps['billing_setting.billing_expr'][name] === 'string'
            ? (maps['billing_setting.billing_expr'][name] as string)
            : undefined
        maps['billing_setting.billing_mode'][name] = 'tiered_expr'
        maps['billing_setting.billing_expr'][name] = buildExpr(
          prevModelExpr,
          entry?.usage_schema
        )
      }
      continue
    }

    if (row.category === 'image-request' && row.unitKind === 'request') {
      maps.ModelPrice[name] = Number(
        fmtPriceNum((row.unitPrice ?? 0) / rate)
      )
      delete maps.ModelRatio[name]
      delete maps.CompletionRatio[name]
      delete maps.CacheRatio[name]
      delete maps['billing_setting.billing_mode'][name]
      delete maps['billing_setting.billing_expr'][name]
      continue
    }

    if (row.category === 'text-token') {
      const inRaw = Number(fmtPriceNum((row.inputPer1M ?? 0) / rate))
      const outRaw = Number(fmtPriceNum((row.outputPer1M ?? 0) / rate))
      const cacheRaw =
        row.cachePer1M !== undefined
          ? Number(fmtPriceNum((row.cachePer1M ?? 0) / rate))
          : undefined

      if (row.tokenStorage === 'ratio' && inRaw > 0) {
        delete maps.ModelPrice[name]
        delete maps['billing_setting.billing_mode'][name]
        delete maps['billing_setting.billing_expr'][name]
        maps.ModelRatio[name] = Number(fmtPriceNum(inRaw / 2))
        maps.CompletionRatio[name] = Number(fmtPriceNum(outRaw / inRaw))
        if (cacheRaw !== undefined) {
          maps.CacheRatio[name] = Number(fmtPriceNum(cacheRaw / inRaw))
        } else {
          delete maps.CacheRatio[name]
        }
      } else {
        delete maps.ModelPrice[name]
        maps['billing_setting.billing_mode'][name] = 'tiered_expr'
        const cacheTerm =
          cacheRaw !== undefined && cacheRaw > 0 ? ` + cr * ${cacheRaw}` : ''
        maps['billing_setting.billing_expr'][name] =
          `tier("base", p * ${inRaw} + c * ${outRaw}${cacheTerm})`
      }
    }
  }

  return Object.fromEntries(
    PRICING_KEYS.map((key) => [key, JSON.stringify(maps[key])])
  ) as PricingOptions
}

export type SpreadsheetPriceTierItem = {
  resolution?: string
  priceCny: number
  videoPriceCny?: number
  outputPriceCny?: number
}

export type SpreadsheetVariableBreakdown = {
  kind:
    | 'video-second-flat'
    | 'video-second-tiered'
    | 'video-token'
    | 'image'
    | 'text-token'
  tiers: SpreadsheetPriceTierItem[]
  inputVideoSameRate?: boolean
  inputVideoFlatCny?: number
  inputImageCny?: number
  cachePer1MCny?: number
}

export function parseSpreadsheetVariableBreakdown(
  model: PricingModel,
  multiplier: number,
  exchange: number
): SpreadsheetVariableBreakdown | null {
  const rate = (exchange > 0 ? exchange : 1) * multiplier
  const primaryExpr =
    (model.billing_mode === 'tiered_expr' && model.billing_expr?.trim()) ||
    model.billing_plugin_variants
      ?.find((v) => v.billing_mode !== 'ratio' && v.billing_expr?.trim())
      ?.billing_expr?.trim() ||
    ''
  if (!primaryExpr) return null

  const vidSec = parseVideoSecondExpr(primaryExpr)
  if (vidSec) {
    if (vidSec.secMode === 'flat' && vidSec.flatSec !== undefined) {
      const sameRate =
        vidSec.flatInputSec !== undefined &&
        Math.abs(vidSec.flatInputSec - vidSec.flatSec) < 1e-9
      return {
        kind: 'video-second-flat',
        tiers: [{ priceCny: Number(fmtPriceNum(vidSec.flatSec * rate)) }],
        inputVideoSameRate: sameRate,
        inputVideoFlatCny:
          !sameRate && vidSec.flatInputSec && vidSec.flatInputSec > 0
            ? Number(fmtPriceNum(vidSec.flatInputSec * rate))
            : undefined,
        inputImageCny:
          vidSec.videoInputImg && vidSec.videoInputImg > 0
            ? Number(fmtPriceNum(vidSec.videoInputImg * rate))
            : undefined,
      }
    }
    const pairs: Array<[string, number | undefined, number | undefined]> = [
      ['480P', vidSec.res480, vidSec.in480],
      ['720P', vidSec.res720, vidSec.in720],
      ['1080P', vidSec.res1080, vidSec.in1080],
      ['4K', vidSec.res4k, vidSec.in4k],
      ['4K HDR', vidSec.res4kHdr, vidSec.in4kHdr],
    ]
    const active = pairs.filter(([, out]) => out !== undefined)
    if (active.length > 0) {
      const anyIn = active.some(([, , inV]) => inV !== undefined && inV > 0)
      const allSameIn =
        anyIn &&
        active.every(
          ([, out, inV]) =>
            inV !== undefined && out !== undefined && Math.abs(inV - out) < 1e-9
        )
      return {
        kind: 'video-second-tiered',
        tiers: active.map(([res, out, inV]) => ({
          resolution: res,
          priceCny: Number(fmtPriceNum((out ?? 0) * rate)),
          videoPriceCny:
            !allSameIn && inV !== undefined && inV > 0
              ? Number(fmtPriceNum(inV * rate))
              : undefined,
        })),
        inputVideoSameRate: allSameIn,
        inputImageCny:
          vidSec.videoInputImg && vidSec.videoInputImg > 0
            ? Number(fmtPriceNum(vidSec.videoInputImg * rate))
            : undefined,
      }
    }
  }

  const vidTok = parseVideoTokenExpr(primaryExpr)
  if (vidTok) {
    const groups: Array<[string, number | undefined, number | undefined]> = [
      ['480P', vidTok.tok480Text, vidTok.tok480Vid],
      ['720P', vidTok.tok720Text, vidTok.tok720Vid],
      ['1080P', vidTok.tok1080Text, vidTok.tok1080Vid],
      ['4K', vidTok.tok4kText, vidTok.tok4kVid],
    ]
    const active = groups.filter(
      ([, tVal, vVal]) => tVal !== undefined || vVal !== undefined
    )
    if (active.length > 0) {
      return {
        kind: 'video-token',
        tiers: active.map(([res, tVal, vVal]) => ({
          resolution: res,
          priceCny: Number(fmtPriceNum((tVal ?? vVal ?? 0) * rate)),
          videoPriceCny:
            vVal !== undefined && vVal !== tVal
              ? Number(fmtPriceNum(vVal * rate))
              : undefined,
        })),
      }
    }
  }

  const img = parseImageExpr(primaryExpr)
  if (img && img.unitPrice !== undefined) {
    return {
      kind: 'image',
      tiers: [{ priceCny: Number(fmtPriceNum(img.unitPrice * rate)) }],
      inputImageCny:
        img.inputImagePrice && img.inputImagePrice > 0
          ? Number(fmtPriceNum(img.inputImagePrice * rate))
          : undefined,
    }
  }

  const visual = tryParseVisualConfig(primaryExpr)
  if (
    visual &&
    visual.tiers.length === 1 &&
    visual.tiers[0].conditions.length === 0 &&
    visual.tiers[0].billing_unit !== 'request'
  ) {
    const t0 = visual.tiers[0]
    return {
      kind: 'text-token',
      tiers: [
        {
          priceCny: Number(fmtPriceNum(t0.input_unit_cost * rate)),
          outputPriceCny: Number(fmtPriceNum(t0.output_unit_cost * rate)),
        },
      ],
      cachePer1MCny:
        t0.cache_read_unit_cost && t0.cache_read_unit_cost > 0
          ? Number(fmtPriceNum(t0.cache_read_unit_cost * rate))
          : undefined,
    }
  }

  return null
}
