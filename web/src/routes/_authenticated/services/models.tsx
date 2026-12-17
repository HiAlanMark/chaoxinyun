import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

export const Route = createFileRoute('/_authenticated/services/models')({
  beforeLoad: ({ search }) => {
    throw redirect({
      to: '/market',
      search: search.q ? { q: search.q } : {},
      replace: true,
    })
  },
  validateSearch: z.object({
    q: z.string().max(256).optional().catch(undefined),
  }),
})
