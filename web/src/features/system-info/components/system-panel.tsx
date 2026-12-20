import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

type SystemPanelProps = {
  icon: LucideIcon
  title: string
  description: string
  actions: ReactNode
  children: ReactNode
}

export function SystemPanel({
  icon: Icon,
  title,
  description,
  actions,
  children,
}: SystemPanelProps) {
  return (
    <Card
      className='cxc-system-panel'
      data-card-hover='false'
      role='region'
      aria-label={title}
    >
      <CardHeader>
        <span className='cxc-system-icon' aria-hidden='true'>
          <Icon />
        </span>
        <CardTitle>
          <h3>{title}</h3>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
        <CardAction className='cxc-admin-actions'>{actions}</CardAction>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
