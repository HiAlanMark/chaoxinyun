import { createFileRoute } from '@tanstack/react-router'

import { StoragePage } from '@/features/chaoxinyun/storage'

export const Route = createFileRoute('/storage')({ component: StoragePage })
