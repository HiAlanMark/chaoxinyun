import { useStatus } from '@/hooks/use-status'
import { publicAPIOrigin } from '@/lib/api-origin'

export function useAPIOrigin() {
  const { status } = useStatus()
  return publicAPIOrigin(status?.server_address)
}
