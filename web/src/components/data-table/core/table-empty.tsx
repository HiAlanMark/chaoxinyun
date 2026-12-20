/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { Database } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { TableRow, TableCell } from '@/components/ui/table'
import { cn } from '@/lib/utils'

interface TableEmptyProps {
  /**
   * Number of columns to span
   */
  colSpan: number
  /**
   * Custom title for empty state
   * @default 'No Data'
   */
  title?: string
  /**
   * Custom description for empty state
   * @default 'No records found. Try adjusting your filters.'
   */
  description?: string
  /**
   * Custom icon component
   * @default Database icon
   */
  icon?: React.ReactNode
  /** Embedded tables can have no filtering controls or secondary text. */
  compact?: boolean
  cellClassName?: string
  /**
   * Additional content to display (e.g., buttons)
   */
  children?: React.ReactNode
}

/**
 * Generic table empty state component
 * Displays a centered empty state message when table has no data
 */
export function TableEmpty({
  colSpan,
  cellClassName,
  ...props
}: TableEmptyProps) {
  return (
    <TableRow>
      <TableCell
        colSpan={colSpan}
        className={cn(
          'cxc-table-empty p-0',
          !props.compact && 'h-[400px]',
          cellClassName
        )}
        data-compact={props.compact || undefined}
      >
        <TableEmptyContent {...props} />
      </TableCell>
    </TableRow>
  )
}

export function TableEmptyContent({
  title,
  description,
  icon,
  compact,
  children,
}: Omit<TableEmptyProps, 'colSpan' | 'cellClassName'>) {
  const { t } = useTranslation()
  return (
    <Empty className='cxc-table-message'>
      <EmptyHeader>
        <EmptyMedia variant='icon'>
          {icon ?? <Database className='size-6' />}
        </EmptyMedia>
        <EmptyTitle>{title ?? t('No Data')}</EmptyTitle>
        {!compact && (
          <EmptyDescription>
            {description ?? t('No records found. Try adjusting your filters.')}
          </EmptyDescription>
        )}
      </EmptyHeader>
      {children}
    </Empty>
  )
}
