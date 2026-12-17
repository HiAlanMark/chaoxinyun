import { createFileRoute } from '@tanstack/react-router'

import { CDNPage } from '@/features/chaoxinyun/business'

export const Route = createFileRoute('/cdn')({ component: CDNPage })
