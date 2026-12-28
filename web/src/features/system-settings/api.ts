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
import type { PricingModel } from '@/features/pricing/types'
import type { OperationPage } from '@/lib/admin-permissions'
import { api } from '@/lib/api'

import type {
  ConfirmPaymentComplianceResponse,
  FetchUpstreamRatiosRequest,
  LogCleanupTask,
  SystemOptionsResponse,
  SystemTaskListResponse,
  SystemTaskFilters,
  SystemTaskResponse,
  UpdateOptionRequest,
  UpdateOptionResponse,
  UpdatePasskeyDomainsRequest,
  UpdatePasskeyDomainsResponse,
  UpstreamChannelsResponse,
  UpstreamRatiosResponse,
} from './types'

// A scoped editor must never read or fall back to the complete site settings.
function optionPath(operation?: OperationPage) {
  if (operation === undefined) return '/api/option/'
  if (operation === 'pricing') throw new Error('Use the model pricing API')
  return `/api/operations/${operation}`
}
export async function getSystemOptions(operation?: OperationPage) {
  const res = await api.get<SystemOptionsResponse>(optionPath(operation), {
    disableDuplicate: !!operation,
  })
  return res.data
}

export async function updateSystemOption(
  request: UpdateOptionRequest | { updates: UpdateOptionRequest[] },
  operation?: OperationPage
) {
  const res = await api.put<UpdateOptionResponse>(
    optionPath(operation),
    request
  )
  return res.data
}

export async function updatePasskeyDomains(
  request: UpdatePasskeyDomainsRequest
) {
  const res = await api.put<UpdatePasskeyDomainsResponse>(
    '/api/option/passkey/domains',
    request,
    {
      validateStatus: (status) =>
        (status >= 200 && status < 300) || status === 409,
    }
  )
  return res.data
}

type AlipayPageInfo = {
  configured: boolean
  confirmed: boolean
  cny: boolean
  gateway: 'offline' | 'ready' | 'unavailable' | 'unchecked'
  notify_url: string
}
type AlipayPageResponse = { success: boolean; data: AlipayPageInfo }
export async function getAlipayPageStatus(check = false) {
  const res = check
    ? await api.post<AlipayPageResponse>(
        '/api/option/alipay_page/check',
        {},
        { skipErrorHandler: true }
      )
    : await api.get<AlipayPageResponse>('/api/option/alipay_page', {
        skipErrorHandler: true,
      })
  if (!res.data.success || !res.data.data) {
    throw new Error('Payment status unavailable')
  }
  return res.data.data
}

export async function confirmPaymentCompliance() {
  const res = await api.post<ConfirmPaymentComplianceResponse>(
    '/api/option/payment_compliance',
    { confirmed: true }
  )
  return res.data
}

export async function startLogCleanupTask(targetTimestamp: number) {
  const res = await api.post<SystemTaskResponse<LogCleanupTask>>(
    '/api/system-task/log-cleanup',
    null,
    {
      params: { target_timestamp: targetTimestamp },
    }
  )
  return res.data
}

export async function getCurrentLogCleanupTask() {
  const res = await api.get<SystemTaskResponse<LogCleanupTask | null>>(
    '/api/system-task/current',
    {
      params: { type: 'log_cleanup' },
    }
  )
  return res.data
}

export async function getSystemTask(taskId: string) {
  const res = await api.get<SystemTaskResponse<LogCleanupTask>>(
    `/api/system-task/${taskId}`
  )
  return res.data
}

export async function listSystemTasks(
  limit = 20,
  filters: SystemTaskFilters = {}
) {
  const res = await api.get<SystemTaskListResponse>('/api/system-task/list', {
    params: { limit, ...filters },
  })
  return res.data
}

export async function resetModelRatios() {
  const res = await api.post<UpdateOptionResponse>(
    '/api/option/rest_model_ratio'
  )
  return res.data
}

export async function getUpstreamChannels() {
  const res = await api.get<UpstreamChannelsResponse>(
    '/api/ratio_sync/channels'
  )
  return res.data
}

export async function fetchUpstreamRatios(request: FetchUpstreamRatiosRequest) {
  const res = await api.post<UpstreamRatiosResponse>(
    '/api/ratio_sync/fetch',
    request
  )
  return res.data
}

export type ChannelBase = {
  request_cny?: number
  input_cny?: number
  output_cny?: number
  scale?: number
}
export type ChannelModelCapability = {
  resolutions?: string[]
  duration?: string
  formats?: string[]
  ratios?: string[]
  note?: string
}
export type ChannelPricingRule = {
  default_scale?: number
  channel_id: number
  channel_ids?: number[]
  label?: string
  closed_all_groups?: boolean
  visible_groups?: string[]
  allowed_groups?: string[]
  model_allowed_groups?: Record<string, string[]>
  group_disabled_models?: Record<string, string[]>
  capabilities?: Record<string, ChannelModelCapability>
  bases?: Record<string, ChannelBase>
  group_ratios?: Record<string, number>
  group_model_ratios?: Record<string, Record<string, number>>
}
export type ChannelPricingMemberSummary = {
  id: number
  name: string
  status: number
  type?: number
  priority?: number
  weight?: number
  tag?: string
  remark?: string
  model_mapping?: Record<string, string>
}
export type ChannelPricingChannel = {
  id: number
  name: string
  status: number
  type?: number
  priority?: number
  weight?: number
  tag?: string
  remark?: string
  groups: Record<string, number>
  model_mapping?: Record<string, string>
  models: PricingModel[] | null
  member_channels?: ChannelPricingMemberSummary[]
}
export type ChannelPricingSystemModel = {
  model_name: string
  vendor_id?: number
  description?: string
  tags?: string
}
export type ChannelPricingData = {
  vendors?: { id: number; name: string }[]
  system_models?: ChannelPricingSystemModel[]
  rules: ChannelPricingRule[]
  channels: ChannelPricingChannel[]
  revision: string
  exchange: number
}
export type ChannelPricingFetchedModels = {
  channel_id: number
  upstream_models: string[]
  addable_models: string[]
  already_mounted_models: string[]
  unregistered_models: string[]
}
export type ChannelPricingAddModelsResult = {
  channel_id: number
  added_models: string[]
  already_mounted_models: string[]
  unregistered_models: string[]
}
export async function getChannelPricing() {
  const { data } = await api.get<{
    success: boolean
    data: ChannelPricingData
  }>('/api/option/channel_pricing')
  if (!data.success) throw new Error('Failed to load channel pricing')
  return data.data
}
export async function saveChannelPricing(
  rule: ChannelPricingRule,
  revision: string
) {
  const { data } = await api.put<{ success: boolean }>(
    '/api/option/channel_pricing',
    { rule, revision, confirm: true }
  )
  if (!data.success) throw new Error('Invalid channel prices')
}
export async function fetchChannelPricingUpstreamModels(channelId: number) {
  const { data } = await api.post<{
    success: boolean
    message?: string
    data: ChannelPricingFetchedModels
  }>('/api/option/channel_pricing/fetch_models', {
    channel_id: channelId,
  })
  if (!data.success) {
    throw new Error(data.message || 'Failed to fetch models')
  }
  return data.data
}
export async function addChannelPricingModels(
  channelId: number,
  models: string[]
) {
  const { data } = await api.post<{
    success: boolean
    message?: string
    data: ChannelPricingAddModelsResult
  }>('/api/option/channel_pricing/models', {
    channel_id: channelId,
    models,
  })
  if (!data.success) {
    throw new Error(data.message || 'Failed to add models')
  }
  return data.data
}
