import { api } from '@/lib/api'

export const GB = 1_000_000_000
export type Grant = { id: number; blocks: number; expires_at: number }
export type StorageProvider = 'oss' | 'tos'
export type Asset = {
  id: string
  filename: string
  user_id: number
  token_id: number
  grant_id: number
  provider: string
  type: 'image' | 'video' | 'audio'
  status: string
  width: number
  height: number
  duration: number
  size: number
  expires_at: number
  created_at: number
}
export type Rates = {
  revision: number
  storage_fen: number
  off_peak_fen: number
  peak_fen: number
}
export type Transfer = {
  id: string
  asset_id: string
  filename: string
  provider: string
  started_at: number
  purpose: 'model' | 'preview' | 'download'
  bytes: number
  rate_fen: number
  revision: number
  amount_cny: string
  cloud_request_id?: string
}
export type Daily = {
  amount_cny: string
  off_peak: number
  peak: number
  legacy_bytes: number
  day: string
  upload: number
  model: number
  preview: number
  download: number
  settled: boolean
  charged_quota: number
}
export type Order = {
  id: number
  blocks: number
  months: number
  yuan: number
  created_at: number
  grant_id: number
  renewal: boolean
  expires_at: number
}
export type Library = {
  rates: Rates
  total: number
  items: Asset[]
  now: number
  today: string
  usage?: { grant_id: number; used: number; count: number }[]
  totals?: { paid: boolean; used: number; count: number }[]
  grants?: Grant[]
  days?: Daily[]
  providers?: StorageProvider[]
  orders?: Order[]
}
export type Filters = {
  page: number
  type: string
  storage: string
  q: string
  user_id: string
}
export const endpoint = '/api/user/media'
export async function readLibrary(
  admin: boolean,
  filter: Filters,
  signal: AbortSignal
) {
  const params = { ...filter, user_id: filter.user_id || '0' }
  const result = (
    await api.get<Library>(admin ? '/api/operations/media' : endpoint, {
      params,
      signal,
      disableDuplicate: true,
    })
  ).data
  if (!Array.isArray(result.items) || !validRates(result.rates)) {
    throw new Error('library')
  }
  // Empty aggregate queries may serialize as null. Keep the admin overview
  // distinct from a single account's capacity and daily charges.
  if (admin && !Number(filter.user_id)) result.totals ??= []
  return result
}
export function price(
  rates: Rates,
  blocks: number,
  months: number,
  idle = 0,
  peak = 0
) {
  return (
    blocks * months * rates.storage_fen +
    (idle * rates.off_peak_fen + peak * rates.peak_fen) / 100
  )
}
export function validRates(r: Rates | undefined): r is Rates {
  return (
    !!r &&
    Number.isSafeInteger(r.revision) &&
    r.revision >= 0 &&
    [r.storage_fen, r.off_peak_fen, r.peak_fen].every(
      (n) => Number.isInteger(n) && n > 0 && n <= 100000
    )
  )
}
export async function getMediaPrices() {
  const { data } = await api.get<Rates>('/api/media/prices')
  if (!validRates(data)) throw new Error('media_prices')
  return data
}
export async function getTransfers(
  adminId: number | undefined,
  day: string,
  asset: string,
  page: number,
  signal: AbortSignal
) {
  const url =
    adminId === undefined
      ? '/api/user/media-traffic'
      : '/api/operations/media-traffic'
  const { data } = await api.get<{
    items: Transfer[]
    more: boolean
    bytes: number
    amount_cny: string
  }>(url, {
    params: { day, asset_id: asset, page, user_id: adminId },
    signal,
    disableDuplicate: true,
  })
  if (!Array.isArray(data.items)) throw new Error('media_traffic')
  return data
}
export function outbound(d: Daily) {
  return d.model + d.download + d.preview
}
export const mediaTypes: Record<string, string> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'audio/mpeg': 'audio',
  'audio/wav': 'audio',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
}
export async function uploadAsset(
  file: File,
  provider: StorageProvider,
  grant: number
) {
  const mime = file.type === 'audio/x-wav' ? 'audio/wav' : file.type
  const ticket = (
    await api.post<{
      upload_url: string
      headers: Record<string, string>
      id: string
    }>(endpoint, {
      filename: file.name,
      provider,
      type: mediaTypes[mime],
      content_type: mime,
      size: file.size,
      grant_id: grant,
    })
  ).data
  if (!ticket.id || !ticket.upload_url?.startsWith('https://')) {
    throw new Error('upload')
  }
  const uploaded = await fetch(ticket.upload_url, {
    method: 'PUT',
    headers: ticket.headers,
    body: file,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  if (!uploaded.ok) throw new Error('upload')
  return inspectAsset(ticket.id)
}
export async function inspectAsset(id: string) {
  const { data } = await api.get<Asset>(`${endpoint}/${id}`)
  if (data.id !== id || data.status !== 'ready') throw new Error('asset')
  return data
}
export async function assetAction(
  a: Asset,
  action: string,
  fields: { filename?: string; grant_id?: number } = {}
) {
  const response = await api.post<{ url?: string; success?: boolean }>(
    `${endpoint}/${a.id}`,
    {
      action,
      ...fields,
    }
  )
  if (action === 'preview' || action === 'download') {
    if (!response.data.url?.startsWith('/api/media/read/')) {
      throw new Error('url')
    }
  } else if (!response.data.success) throw new Error('action')
  return response
}
export async function orderSpace(
  rates: Rates,
  blocks: number,
  months: number,
  key: string,
  grant = 0
) {
  const result = await api.post<Order>(`${endpoint}-orders`, {
    blocks,
    months,
    request_id: key,
    revision: rates.revision,
    grant_id: grant,
  })
  if (!result.data.id || result.data.yuan !== price(rates, blocks, months)) {
    throw new Error('order')
  }
  return result.data
}
