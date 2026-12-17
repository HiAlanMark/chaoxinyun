import { createFileRoute } from '@tanstack/react-router'

import { ServerPage } from '@/features/chaoxinyun/business'

export const Route = createFileRoute('/servers')({ component: ServerPage })
