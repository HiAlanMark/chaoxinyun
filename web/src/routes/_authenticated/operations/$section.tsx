import { createFileRoute, redirect } from '@tanstack/react-router'

import { OperationsPage } from '@/features/system-settings/operation-editor'
import { canOpenOperation } from '@/lib/admin-permissions'
import { useAuthStore } from '@/stores/auth-store'

export const Route = createFileRoute('/_authenticated/operations/$section')({
  beforeLoad: ({ params }) => {
    if (!canOpenOperation(useAuthStore.getState().auth.user, params.section)) {
      throw redirect({ to: '/403' })
    }
  },
  component: OperationsRoute,
})

function OperationsRoute() {
  const { section } = Route.useParams()
  return <OperationsPage section={section} />
}
