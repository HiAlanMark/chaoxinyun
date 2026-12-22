import { createFileRoute, redirect } from '@tanstack/react-router'

import { MediaLibrary } from '@/features/media-library'
import { hasOperation } from '@/lib/admin-permissions'
import { useAuthStore } from '@/stores/auth-store'

export const Route = createFileRoute('/_authenticated/media-admin/')({
  beforeLoad: () => {
    if (!hasOperation(useAuthStore.getState().auth.user, 'usage')) {
      throw redirect({ to: '/403' })
    }
  },
  component: () => <MediaLibrary admin />,
})
