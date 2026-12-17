import { API_KEY_STATUS } from '@/features/keys/constants'
import type { ApiKey } from '@/features/keys/types'

// Match the server's effective status even before the next API request.
// New API initializes accessed_time to created_time on an unused key.
export function effectiveKeys(items: ApiKey[], now: number): ApiKey[] {
  return items.map((item) => {
    if (item.accessed_time === item.created_time && item.used_quota === 0) {
      item = { ...item, accessed_time: 0 }
    }
    if (item.status !== API_KEY_STATUS.ENABLED) return item
    if (item.expired_time !== -1 && item.expired_time < now) {
      return { ...item, status: API_KEY_STATUS.EXPIRED }
    }
    if (!item.unlimited_quota && item.remain_quota <= 0) {
      return { ...item, status: API_KEY_STATUS.EXHAUSTED }
    }
    return item
  })
}
