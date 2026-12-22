import { useQuery } from '@tanstack/react-query'

import { getUserModels } from '@/lib/api'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

export function useAvailableModels(enabled = true) {
  const id = useAuthStore((s) => s.auth.user?.id)
  const group = useAuthStore((s) => s.auth.user?.group)
  return useQuery({
    queryKey: ['console', 'available-models', id, group],
    enabled: !!id && enabled,
    queryFn: async () => {
      const response = requireServerSuccess(
        await getUserModels(undefined, true)
      )
      const all = new Set(response.data ?? [])
      return {
        all: [...all],
        featured: (response.featured ?? []).filter((id) => all.has(id)),
      }
    },
    staleTime: 15_000,
  })
}
