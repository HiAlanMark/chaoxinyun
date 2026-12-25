import type {
  ChannelBase,
  ChannelModelCapability,
  ChannelPricingChannel,
  ChannelPricingRule,
} from '../api'

const PREFERRED_GROUPS = [
  'default',
  'standard',
  'professional',
  'flagship',
  'enterprise',
  'vip',
  'vip1',
  'VIP2',
  'svip',
]

export const GROUP_COLUMNS_PER_PAGE = 3
export const MATRIX_INLINE_GROUP_THRESHOLD = 6
export const MATRIX_DEFAULT_COLUMN_CAP = 3

export function paginateGroupSlots(
  groups: string[],
  page: number,
  pageSize = GROUP_COLUMNS_PER_PAGE
): {
  slots: Array<string | null>
  currentPage: number
  totalPages: number
  startIndex: number
  endIndex: number
} {
  const totalPages = Math.max(1, Math.ceil(groups.length / pageSize))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const startIndex = (currentPage - 1) * pageSize
  const slice = groups.slice(startIndex, startIndex + pageSize)
  const slots: Array<string | null> = Array.from(
    { length: pageSize },
    (_, idx) => slice[idx] ?? null
  )
  return {
    slots,
    currentPage,
    totalPages,
    startIndex,
    endIndex: startIndex + slice.length,
  }
}

export const fmtRate = (n: number) => Number(n.toFixed(9)).toString()

export function hasGroupDiscountOnChannel(
  group: string,
  ch: ChannelPricingChannel,
  rule: ChannelPricingRule
) {
  if (group === 'default') return true
  if ((ch.groups[group] ?? 1) !== 1) return true
  if (rule.group_ratios?.[group] !== undefined) return true
  if ((rule.group_disabled_models?.[group]?.length ?? 0) > 0) return true
  if (
    Object.values(rule.model_allowed_groups ?? {}).some((gs) =>
      gs.includes(group)
    )
  ) {
    return true
  }
  const modelMap = rule.group_model_ratios?.[group]
  return !!modelMap && Object.keys(modelMap).length > 0
}

export function compareUserGroupNames(a: string, b: string): number {
  if (a === b) return 0
  if (a === 'default') return -1
  if (b === 'default') return 1
  const idxA = PREFERRED_GROUPS.indexOf(a)
  const idxB = PREFERRED_GROUPS.indexOf(b)
  if (idxA !== -1 && idxB !== -1) return idxA - idxB
  if (idxA !== -1) return -1
  if (idxB !== -1) return 1
  return a.localeCompare(b)
}

export function sortChannelGroups(
  ch: ChannelPricingChannel,
  _rule?: ChannelPricingRule
) {
  const keys = Object.keys(ch.groups)
  return keys.sort(compareUserGroupNames)
}

export function selectDefaultMatrixGroups(
  orderedGroups: string[],
  ch: ChannelPricingChannel,
  rule: ChannelPricingRule
): string[] {
  if (orderedGroups.length <= MATRIX_INLINE_GROUP_THRESHOLD) {
    return orderedGroups
  }
  const picked: string[] = []
  const allowed = new Set(rule.allowed_groups ?? [])
  for (const g of orderedGroups) {
    if (
      g === 'default' ||
      allowed.has(g) ||
      hasGroupDiscountOnChannel(g, ch, rule)
    ) {
      picked.push(g)
      if (picked.length >= MATRIX_DEFAULT_COLUMN_CAP) return picked
    }
  }
  for (const g of orderedGroups) {
    if (!picked.includes(g)) {
      picked.push(g)
      if (picked.length >= MATRIX_DEFAULT_COLUMN_CAP) break
    }
  }
  return picked
}

export function collectAllWorkbookGroups(
  channels: ChannelPricingChannel[],
  rules: ChannelPricingRule[]
): { groups: string[]; defaultRates: Record<string, number> } {
  const defaultRates: Record<string, number> = { default: 1 }
  for (const ch of channels) {
    for (const [g, rate] of Object.entries(ch.groups ?? {})) {
      if (!g || g === 'auto') continue
      defaultRates[g] = rate
    }
  }
  for (const r of rules) {
    for (const g of r.allowed_groups ?? []) {
      if (g && g !== 'auto' && defaultRates[g] === undefined) {
        defaultRates[g] = 1
      }
    }
    for (const gs of Object.values(r.model_allowed_groups ?? {})) {
      for (const g of gs) {
        if (g && g !== 'auto' && defaultRates[g] === undefined) {
          defaultRates[g] = 1
        }
      }
    }
    for (const g of Object.keys(r.group_disabled_models ?? {})) {
      if (g && g !== 'auto' && defaultRates[g] === undefined) {
        defaultRates[g] = 1
      }
    }
    for (const g of Object.keys(r.group_ratios ?? {})) {
      if (g && g !== 'auto' && defaultRates[g] === undefined) {
        defaultRates[g] = 1
      }
    }
    for (const g of Object.keys(r.group_model_ratios ?? {})) {
      if (g && g !== 'auto' && defaultRates[g] === undefined) {
        defaultRates[g] = 1
      }
    }
  }
  const groups = Object.keys(defaultRates).sort(compareUserGroupNames)
  return { groups, defaultRates }
}

export function isGroupAllowedOnRule(
  group: string,
  rule: ChannelPricingRule
): boolean {
  if (!rule.allowed_groups || rule.allowed_groups.length === 0) return true
  return rule.allowed_groups.includes(group)
}

export function isGroupModelAllowedOnRule(
  group: string,
  modelName: string,
  rule: ChannelPricingRule
): boolean {
  if (!isGroupAllowedOnRule(group, rule)) return false
  const whitelist = rule.model_allowed_groups?.[modelName]
  if (whitelist && whitelist.length > 0 && !whitelist.includes(group)) {
    return false
  }
  const disabled = rule.group_disabled_models?.[group]
  if (disabled && disabled.includes(modelName)) {
    return false
  }
  return true
}

export function toggleGroupModelAccessOnRule(
  rule: ChannelPricingRule,
  group: string,
  modelName: string,
  allowed: boolean
): ChannelPricingRule {
  const nextAllowedMap: Record<string, string[]> = {
    ...rule.model_allowed_groups,
  }
  const nextDisabledMap: Record<string, string[]> = {
    ...rule.group_disabled_models,
  }
  const whitelist = nextAllowedMap[modelName]
  const hasWhitelist = Boolean(whitelist && whitelist.length > 0)

  if (allowed) {
    const prevDisabled = nextDisabledMap[group] ?? []
    const filteredDisabled = prevDisabled.filter((m) => m !== modelName)
    if (filteredDisabled.length > 0) {
      nextDisabledMap[group] = filteredDisabled
    } else {
      delete nextDisabledMap[group]
    }
    if (hasWhitelist && !whitelist.includes(group)) {
      nextAllowedMap[modelName] = [...whitelist, group].sort()
    }
  } else {
    if (hasWhitelist && whitelist.length > 1 && whitelist.includes(group)) {
      nextAllowedMap[modelName] = whitelist.filter((g) => g !== group).sort()
      const prevDisabled = nextDisabledMap[group] ?? []
      const filteredDisabled = prevDisabled.filter((m) => m !== modelName)
      if (filteredDisabled.length > 0) {
        nextDisabledMap[group] = filteredDisabled
      } else {
        delete nextDisabledMap[group]
      }
    } else {
      // Either no whitelist is active, or group is the sole entry in whitelist
      // (adding to group_disabled_models closes it safely without opening to all!).
      const merged = [
        ...new Set([...(nextDisabledMap[group] ?? []), modelName]),
      ].sort()
      nextDisabledMap[group] = merged
    }
  }

  return {
    ...rule,
    model_allowed_groups:
      Object.keys(nextAllowedMap).length > 0 ? nextAllowedMap : undefined,
    group_disabled_models:
      Object.keys(nextDisabledMap).length > 0 ? nextDisabledMap : undefined,
  }
}

export function setModelExclusiveGroupsOnRule(
  rule: ChannelPricingRule,
  modelName: string,
  groups?: string[]
): ChannelPricingRule {
  const nextAllowedMap: Record<string, string[]> = {
    ...rule.model_allowed_groups,
  }
  const nextDisabledMap: Record<string, string[]> = {
    ...rule.group_disabled_models,
  }
  const clean = [...new Set((groups ?? []).map((g) => g.trim()).filter(Boolean))].sort()
  if (clean.length > 0) {
    nextAllowedMap[modelName] = clean
    for (const g of clean) {
      if (nextDisabledMap[g]?.includes(modelName)) {
        const rest = nextDisabledMap[g].filter((m) => m !== modelName)
        if (rest.length > 0) nextDisabledMap[g] = rest
        else delete nextDisabledMap[g]
      }
    }
  } else {
    delete nextAllowedMap[modelName]
  }
  return {
    ...rule,
    model_allowed_groups:
      Object.keys(nextAllowedMap).length > 0 ? nextAllowedMap : undefined,
    group_disabled_models:
      Object.keys(nextDisabledMap).length > 0 ? nextDisabledMap : undefined,
  }
}

export function toggleSingleGroupVisibilityOnRule(
  rule: ChannelPricingRule,
  allGroups: string[],
  group: string,
  visible: boolean
): ChannelPricingRule {
  const hasRestriction = (rule.allowed_groups?.length ?? 0) > 0
  if (!hasRestriction) {
    if (visible) return rule
    const remaining = allGroups.filter((g) => g !== group).sort()
    if (remaining.length === 0) return rule
    return { ...rule, allowed_groups: remaining }
  }
  const current = new Set(rule.allowed_groups ?? [])
  if (visible) {
    current.add(group)
  } else {
    if (current.size <= 1 && current.has(group)) {
      return rule
    }
    current.delete(group)
  }
  return { ...rule, allowed_groups: [...current].sort() }
}

export function cloneGroupIntoChannelRules(
  rules: ChannelPricingRule[],
  channels: ChannelPricingChannel[],
  sourceGroup: string,
  targetGroup: string,
  targetDefaultRatio: number
): Array<{ channel: ChannelPricingChannel; rule: ChannelPricingRule }> {
  if (!sourceGroup || !targetGroup || sourceGroup === targetGroup) return []
  const byId = new Map<number, ChannelPricingRule>()
  for (const r of rules) byId.set(r.channel_id, r)

  const updates: Array<{
    channel: ChannelPricingChannel
    rule: ChannelPricingRule
  }> = []

  for (const ch of channels) {
    const existing = byId.get(ch.id)
    if (!existing) continue
    const srcChannelRatio = existing.group_ratios?.[sourceGroup]
    const srcModelRatios = existing.group_model_ratios?.[sourceGroup]
    const hasSrcModels =
      !!srcModelRatios && Object.keys(srcModelRatios).length > 0
    const srcInAllowed = Boolean(
      existing.allowed_groups &&
        existing.allowed_groups.length > 0 &&
        existing.allowed_groups.includes(sourceGroup)
    )
    const srcDisabledModels = existing.group_disabled_models?.[sourceGroup]
    const hasSrcDisabledModels =
      !!srcDisabledModels && srcDisabledModels.length > 0
    const srcModelWhitelists = Object.entries(
      existing.model_allowed_groups ?? {}
    ).filter(([, gs]) => gs.includes(sourceGroup))
    const hasSrcModelWhitelists = srcModelWhitelists.length > 0

    if (
      srcChannelRatio === undefined &&
      !hasSrcModels &&
      !srcInAllowed &&
      !hasSrcDisabledModels &&
      !hasSrcModelWhitelists
    ) {
      continue
    }

    const nextModelAllowed: Record<string, string[]> = {
      ...existing.model_allowed_groups,
    }
    for (const [mName, gs] of srcModelWhitelists) {
      nextModelAllowed[mName] = [...new Set([...gs, targetGroup])].sort()
    }

    const nextRule: ChannelPricingRule = {
      ...existing,
      ...(srcInAllowed
        ? {
            allowed_groups: [
              ...new Set([...(existing.allowed_groups ?? []), targetGroup]),
            ].sort(),
          }
        : {}),
      ...(hasSrcModelWhitelists
        ? { model_allowed_groups: nextModelAllowed }
        : {}),
      ...(hasSrcDisabledModels
        ? {
            group_disabled_models: {
              ...existing.group_disabled_models,
              [targetGroup]: [...srcDisabledModels],
            },
          }
        : {}),
      ...(srcChannelRatio !== undefined
        ? {
            group_ratios: {
              ...existing.group_ratios,
              [targetGroup]: srcChannelRatio,
            },
          }
        : {}),
      ...(hasSrcModels
        ? {
            group_model_ratios: {
              ...existing.group_model_ratios,
              [targetGroup]: { ...srcModelRatios },
            },
          }
        : {}),
    }

    const augmentedChannel: ChannelPricingChannel = {
      ...ch,
      groups: {
        ...ch.groups,
        [targetGroup]: targetDefaultRatio,
      },
    }
    updates.push({
      channel: augmentedChannel,
      rule: sanitizeRuleForChannel(nextRule, augmentedChannel),
    })
  }

  return updates
}

export function resolveTariffScale(
  rule: ChannelPricingRule,
  base?: ChannelBase
) {
  if (base) return base.scale ?? 1
  return rule.default_scale ?? 1
}

export function resolveGroupRate(
  ch: ChannelPricingChannel,
  rule: ChannelPricingRule,
  group: string,
  modelName: string
): { rate: number; inherited: number; source: 'model' | 'channel' | 'default' } {
  const groupDefault = ch.groups[group] ?? 1
  const channelOverride = rule.group_ratios?.[group]
  const inherited = channelOverride ?? groupDefault
  const modelOverride = rule.group_model_ratios?.[group]?.[modelName]
  if (modelOverride !== undefined) {
    return { rate: modelOverride, inherited, source: 'model' }
  }
  if (channelOverride !== undefined) {
    return { rate: channelOverride, inherited: groupDefault, source: 'channel' }
  }
  return { rate: groupDefault, inherited: groupDefault, source: 'default' }
}

function invalidChannelNum(v: number, max = 1) {
  return !Number.isFinite(v) || v < 0 || v > max || (v !== 0 && v < 1e-9)
}

export function isChannelRuleInvalid(rule: ChannelPricingRule) {
  const defaultScale = rule.default_scale ?? 1
  if (invalidChannelNum(defaultScale, 100)) return true
  if (rule.label && (rule.label.length > 40 || /[\r\n<>]/.test(rule.label))) {
    return true
  }
  if (
    rule.allowed_groups?.some(
      (g) => !g.trim() || g === '*' || g === 'auto' || /[,\r\n<>]/.test(g)
    )
  ) {
    return true
  }
  if (
    Object.entries(rule.model_allowed_groups ?? {}).some(
      ([m, gs]) =>
        !m.trim() ||
        m === '*' ||
        gs.some(
          (g) => !g.trim() || g === '*' || g === 'auto' || /[,\r\n<>]/.test(g)
        )
    )
  ) {
    return true
  }
  if (
    Object.entries(rule.group_disabled_models ?? {}).some(
      ([g, ms]) =>
        !g.trim() ||
        g === '*' ||
        g === 'auto' ||
        /[,\r\n<>]/.test(g) ||
        ms.some((m) => !m.trim() || m === '*')
    )
  ) {
    return true
  }
  if (
    Object.values(rule.capabilities ?? {}).some(
      (cap) =>
        (cap.duration !== undefined &&
          (cap.duration.length > 40 || /[\r\n<>]/.test(cap.duration))) ||
        (cap.note !== undefined &&
          (cap.note.length > 200 || /[\r\n<>]/.test(cap.note)))
    )
  ) {
    return true
  }
  if (
    Object.values(rule.group_ratios ?? {}).some((v) => invalidChannelNum(v, 1))
  ) {
    return true
  }
  if (
    Object.values(rule.group_model_ratios ?? {}).some((row) =>
      Object.values(row).some((v) => invalidChannelNum(v, 1))
    )
  ) {
    return true
  }
  return Object.values(rule.bases ?? {}).some(
    (b) =>
      b.input_cny === 0 ||
      Object.values(b).some((v) => invalidChannelNum(v, 1e8)) ||
      (b.scale !== undefined && invalidChannelNum(b.scale, 100))
  )
}

export function sanitizeRuleForChannel(
  rule: ChannelPricingRule,
  ch: ChannelPricingChannel
): ChannelPricingRule {
  const validModels = new Set((ch.models ?? []).map((m) => m.model_name))
  const validGroups = new Set(Object.keys(ch.groups))

  const bases: Record<string, ChannelBase> = {}
  for (const [name, base] of Object.entries(rule.bases ?? {})) {
    if (!validModels.has(name)) continue
    const hasValue =
      base.scale !== undefined ||
      base.request_cny !== undefined ||
      base.input_cny !== undefined ||
      base.output_cny !== undefined
    if (hasValue) bases[name] = base
  }

  const groupRatios: Record<string, number> = {}
  for (const [group, val] of Object.entries(rule.group_ratios ?? {})) {
    if (validGroups.has(group) && val !== undefined) {
      groupRatios[group] = val
    }
  }

  const groupModelRatios: Record<string, Record<string, number>> = {}
  for (const [group, models] of Object.entries(rule.group_model_ratios ?? {})) {
    if (!validGroups.has(group)) continue
    const cleanRow: Record<string, number> = {}
    for (const [name, val] of Object.entries(models)) {
      if (validModels.has(name) && val !== undefined) {
        cleanRow[name] = val
      }
    }
    if (Object.keys(cleanRow).length > 0) {
      groupModelRatios[group] = cleanRow
    }
  }

  const allowedGroups = [
    ...new Set(
      (rule.allowed_groups ?? [])
        .map((g) => g.trim())
        .filter((g) => g && validGroups.has(g))
    ),
  ].sort()

  const modelAllowedGroups: Record<string, string[]> = {}
  for (const [name, groups] of Object.entries(
    rule.model_allowed_groups ?? {}
  )) {
    if (!validModels.has(name)) continue
    const clean = [
      ...new Set(
        (groups ?? []).map((g) => g.trim()).filter((g) => g && validGroups.has(g))
      ),
    ].sort()
    if (clean.length > 0) modelAllowedGroups[name] = clean
  }

  const groupDisabledModels: Record<string, string[]> = {}
  for (const [group, models] of Object.entries(
    rule.group_disabled_models ?? {}
  )) {
    if (!validGroups.has(group)) continue
    const clean = [
      ...new Set(
        (models ?? [])
          .map((m) => m.trim())
          .filter((m) => m && validModels.has(m))
      ),
    ].sort()
    if (clean.length > 0) groupDisabledModels[group] = clean
  }

  const capabilities: Record<string, ChannelModelCapability> = {}
  for (const [name, cap] of Object.entries(rule.capabilities ?? {})) {
    if (!validModels.has(name) || !cap) continue
    const resolutions = (cap.resolutions ?? [])
      .map((r) => r.trim().toUpperCase())
      .filter(Boolean)
    const formats = (cap.formats ?? [])
      .map((f) => f.trim().toUpperCase())
      .filter(Boolean)
    const ratios = (cap.ratios ?? []).map((r) => r.trim()).filter(Boolean)
    const duration = cap.duration?.trim() ?? ''
    const note = cap.note?.trim() ?? ''
    if (
      resolutions.length > 0 ||
      formats.length > 0 ||
      ratios.length > 0 ||
      duration ||
      note
    ) {
      capabilities[name] = {
        ...(resolutions.length > 0 ? { resolutions } : {}),
        ...(duration ? { duration } : {}),
        ...(formats.length > 0 ? { formats } : {}),
        ...(ratios.length > 0 ? { ratios } : {}),
        ...(note ? { note } : {}),
      }
    }
  }

  const trimmedLabel = rule.label?.trim() ?? ''
  return {
    channel_id: ch.id,
    ...(trimmedLabel ? { label: trimmedLabel } : {}),
    ...(allowedGroups.length > 0 ? { allowed_groups: allowedGroups } : {}),
    ...(Object.keys(modelAllowedGroups).length > 0
      ? { model_allowed_groups: modelAllowedGroups }
      : {}),
    ...(Object.keys(groupDisabledModels).length > 0
      ? { group_disabled_models: groupDisabledModels }
      : {}),
    ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
    ...(rule.default_scale !== undefined
      ? { default_scale: rule.default_scale }
      : {}),
    ...(Object.keys(bases).length > 0 ? { bases } : {}),
    ...(Object.keys(groupRatios).length > 0
      ? { group_ratios: groupRatios }
      : {}),
    ...(Object.keys(groupModelRatios).length > 0
      ? { group_model_ratios: groupModelRatios }
      : {}),
  }
}

export type ChannelRuleDiffItem = {
  target: string
  before: string
  after: string
  lowPriceWarning: boolean
}

export function summarizeChannelRuleDiffs(
  ch: ChannelPricingChannel,
  before: ChannelPricingRule | undefined,
  after: ChannelPricingRule
): ChannelRuleDiffItem[] {
  const prev = before ?? { channel_id: ch.id }
  const items: ChannelRuleDiffItem[] = []
  const prefix = `#${ch.id} ${ch.name}`

  const prevLabel = prev.label?.trim() ?? ''
  const nextLabel = after.label?.trim() ?? ''
  if (prevLabel !== nextLabel) {
    items.push({
      target: `${prefix} · Public Name`,
      before: prevLabel || `#${ch.id}`,
      after: nextLabel || `#${ch.id}`,
      lowPriceWarning: false,
    })
  }

  const prevAllowed = [...(prev.allowed_groups ?? [])].sort().join(', ')
  const nextAllowed = [...(after.allowed_groups ?? [])].sort().join(', ')
  if (prevAllowed !== nextAllowed) {
    items.push({
      target: `${prefix} · Visible Groups`,
      before: prevAllowed || 'All',
      after: nextAllowed || 'All',
      lowPriceWarning: false,
    })
  }

  const prevScale = prev.default_scale ?? 1
  const nextScale = after.default_scale ?? 1
  if (prev.default_scale !== after.default_scale && prevScale !== nextScale) {
    items.push({
      target: `${prefix} · Tariff`,
      before: `${fmtRate(prevScale * 100)}%`,
      after: `${fmtRate(nextScale * 100)}%`,
      lowPriceWarning: nextScale < 0.2,
    })
  }

  for (const g of Object.keys(ch.groups)) {
    const pVal = prev.group_ratios?.[g]
    const nVal = after.group_ratios?.[g]
    if (pVal !== nVal) {
      const defPct = fmtRate((ch.groups[g] ?? 1) * 100)
      items.push({
        target: `${prefix} · ${g}`,
        before:
          pVal === undefined ? `${defPct}%` : `${fmtRate(pVal * 100)}%`,
        after:
          nVal === undefined ? `${defPct}%` : `${fmtRate(nVal * 100)}%`,
        lowPriceWarning: nVal !== undefined && nVal < 0.2,
      })
    }

    const pModels = prev.group_model_ratios?.[g] ?? {}
    const nModels = after.group_model_ratios?.[g] ?? {}
    for (const mName of new Set([
      ...Object.keys(pModels),
      ...Object.keys(nModels),
    ])) {
      const pm = pModels[mName]
      const nm = nModels[mName]
      if (pm !== nm) {
        const inh = fmtRate(
          ((after.group_ratios?.[g] ?? ch.groups[g] ?? 1) * 100)
        )
        items.push({
          target: `${prefix} · ${mName} · ${g}`,
          before: pm === undefined ? `${inh}%` : `${fmtRate(pm * 100)}%`,
          after: nm === undefined ? `${inh}%` : `${fmtRate(nm * 100)}%`,
          lowPriceWarning: nm !== undefined && nm < 0.2,
        })
      }
    }
  }

  for (const m of ch.models ?? []) {
    const pb = prev.bases?.[m.model_name]
    const nb = after.bases?.[m.model_name]
    if (JSON.stringify(pb ?? null) !== JSON.stringify(nb ?? null)) {
      const fmtB = (b?: ChannelBase) => {
        if (!b) return `${fmtRate(nextScale * 100)}%`
        if (b.request_cny !== undefined) return `¥${fmtRate(b.request_cny)}`
        if (b.input_cny !== undefined) {
          return `¥${fmtRate(b.input_cny)} / ¥${fmtRate(b.output_cny ?? 0)}`
        }
        if (b.scale !== undefined) return `${fmtRate(b.scale * 100)}%`
        return '—'
      }
      items.push({
        target: `${prefix} · ${m.model_name}`,
        before: fmtB(pb),
        after: fmtB(nb),
        lowPriceWarning:
          (nb?.scale !== undefined && nb.scale < 0.2) || nb?.request_cny === 0,
      })
    }
    const pCap = prev.capabilities?.[m.model_name]
    const nCap = after.capabilities?.[m.model_name]
    if (JSON.stringify(pCap ?? null) !== JSON.stringify(nCap ?? null)) {
      const fmtCap = (cap?: ChannelModelCapability) => {
        if (!cap) return 'Default'
        const parts = [
          cap.resolutions?.join('/'),
          cap.duration,
          cap.formats?.join('/'),
          cap.note,
        ].filter(Boolean)
        return parts.join(' · ') || 'Default'
      }
      items.push({
        target: `${prefix} · ${m.model_name} · Specs`,
        before: fmtCap(pCap),
        after: fmtCap(nCap),
        lowPriceWarning: false,
      })
    }
    const pModelAllowed = [...(prev.model_allowed_groups?.[m.model_name] ?? [])]
      .sort()
      .join(', ')
    const nModelAllowed = [
      ...(after.model_allowed_groups?.[m.model_name] ?? []),
    ]
      .sort()
      .join(', ')
    if (pModelAllowed !== nModelAllowed) {
      items.push({
        target: `${prefix} · ${m.model_name} · Visible Groups`,
        before: pModelAllowed || 'Follow passage',
        after: nModelAllowed || 'Follow passage',
        lowPriceWarning: false,
      })
    }
    for (const g of Object.keys(ch.groups)) {
      const pDis = prev.group_disabled_models?.[g]?.includes(m.model_name) ?? false
      const nDis =
        after.group_disabled_models?.[g]?.includes(m.model_name) ?? false
      if (pDis !== nDis) {
        items.push({
          target: `${prefix} · ${m.model_name} · ${g} Access`,
          before: pDis ? 'Closed' : 'Open',
          after: nDis ? 'Closed' : 'Open',
          lowPriceWarning: false,
        })
      }
    }
  }

  return items
}

