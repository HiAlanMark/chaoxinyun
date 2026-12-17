import { createFileRoute } from '@tanstack/react-router'

import { TeamPage } from '@/features/cxy-console/teams'

export const Route = createFileRoute('/_authenticated/teams/')({
  component: TeamPage,
})
