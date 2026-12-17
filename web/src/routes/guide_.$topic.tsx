import { createFileRoute, notFound } from '@tanstack/react-router'

import { GuidePage } from '@/features/chaoxinyun/documents'

export const Route = createFileRoute('/guide_/$topic')({
  beforeLoad: async ({ params }) => {
    const { handbook } = await import('@/features/chaoxinyun/handbook')
    if (!handbook.some((c) => c.slug === params.topic)) throw notFound()
  },
  component: GuidePage,
})
