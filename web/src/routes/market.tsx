import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { MarketPage } from '@/features/chaoxinyun'

export const Route = createFileRoute('/market')({
  validateSearch: z.object({
    q: z.string().max(256).optional().catch(undefined),
    category: z.string().optional().catch(undefined),
    vendor: z.string().optional().catch(undefined),
  }),
  component: MarketPage,
})
