import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'

type Metric = {
  label: string
  value: ReactNode
  hint?: ReactNode
  icon: LucideIcon
  tone?: 'blue' | 'jade' | 'purple' | 'orange' | 'slate'
}
export function CloudMetrics({
  items,
  loading = false,
  label,
}: {
  items: Metric[]
  loading?: boolean
  label: string
}) {
  return (
    <dl className='cxc-metrics' aria-busy={loading} aria-label={label}>
      {items.map(({ label: name, value, hint, icon: Icon, tone = 'blue' }) => (
        <div key={name} className='cxc-metric' data-tone={tone}>
          <dt>
            <span>{name}</span>
            <span className='cxc-metric-icon'>
              <Icon size={17} strokeWidth={1.85} />
            </span>
          </dt>
          <dd>
            {loading ? (
              <Skeleton className='h-6 w-20 rounded' />
            ) : (
              (value ?? '—')
            )}
          </dd>
          {hint && <dd className='cxc-metric-hint'>{hint}</dd>}
        </div>
      ))}
    </dl>
  )
}
