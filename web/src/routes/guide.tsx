import { createFileRoute } from '@tanstack/react-router'

import { GuidePage } from '@/features/chaoxinyun/documents'

export const Route = createFileRoute('/guide')({
  component: GuidePage,
})
