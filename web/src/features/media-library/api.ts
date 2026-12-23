import { api } from '@/lib/api'

export const GB = 1_000_000_000
export type Grant = { id: number; blocks: number; expires_at: number }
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
export type Daily = {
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
  total: number
  items: Asset[]
  now: number
  today: string
  usage?: { grant_id: number; used: number; count: number }[]
  totals?: { paid: boolean; used: number; count: number }[]
  grants?: Grant[]
  days?: Daily[]
  models?: string[]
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
  if (!Array.isArray(result.items)) throw new Error('library')
  // Empty aggregate queries may serialize as null. Keep the admin overview
  // distinct from a single account's capacity and daily charges.
  if (admin && !Number(filter.user_id)) result.totals ??= []
  return result
}
export function price(blocks: number, months: number, traffic = 0) {
  return blocks * 15 * months + traffic * 0.15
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
export async function uploadAsset(file: File, model: string, grant: number) {
  const mime = file.type === 'audio/x-wav' ? 'audio/wav' : file.type
  const ticket = (
    await api.post<{
      upload_url: string
      headers: Record<string, string>
      id: string
    }>(endpoint, {
      filename: file.name,
      model,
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
  blocks: number,
  months: number,
  key: string,
  grant = 0
) {
  const result = await api.post<Order>(`${endpoint}-orders`, {
    blocks,
    months,
    request_id: key,
    grant_id: grant,
  })
  if (!result.data.id || result.data.yuan !== price(blocks, months)) {
    throw new Error('order')
  }
  return result.data
}
