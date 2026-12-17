import { useQuery } from '@tanstack/react-query'

import { getUserModels } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

export function useAvailableModels(enabled = true) {
  const id = useAuthStore((s) => s.auth.user?.id)
  return useQuery({
    queryKey: ['console', 'available-models', id],
    enabled: !!id && enabled,
    queryFn: async () => [
      ...new Set(requireServerSuccess(await getUserModels()).data ?? []),
    ],
    staleTime: 15_000,
  })
}
