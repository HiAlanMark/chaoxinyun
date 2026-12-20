import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { MarketPage } from '@/features/chaoxinyun'
import { levels } from '@/features/chaoxinyun/formats'

export const Route = createFileRoute('/market')({
  validateSearch: z.object({
    q: z.string().max(256).optional().catch(undefined),
    category: z.string().optional().catch(undefined),
    resolution: z.enum(levels).optional().catch(undefined),
    vendor: z.string().optional().catch(undefined),
  }),
  component: MarketPage,
})
