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
import { flexRender, type Row } from '@tanstack/react-table'
import { memo } from 'react'
import { useTranslation } from 'react-i18next'

import { GroupBadge } from '@/components/group-badge'
import { StatusBadgeTypeContext } from '@/components/status-badge'

import { isTagAggregateRow, parseGroupsList, parseModelsList } from '../lib'
import type { Channel } from '../types'
import { ChannelRowActionsLayoutContext } from './channel-row-actions-context'
import { useChannels } from './channels-provider'

const SENSITIVE_MASK = '••••'

/**
 * Bespoke channel card for the card view. Reuses every column's existing cell
 * renderer via `flexRender`, so the table's information and interactions are
 * preserved: row selection, provider/multi-key/IO.NET type badge, id,
 * name/remark + warning icons, status (with tooltips), groups, inline
 * priority/weight spinners, balance refresh, response/test times, tag
 * expand-collapse, and the per-row (or per-tag) actions menu.
 */
function ChannelCardComponent({
  row,
  isSelected,
  reorderEnabled = false,
}: {
  row: Row<Channel>
  isSelected: boolean
  reorderEnabled?: boolean
}) {
  const { t } = useTranslation()
  const { sensitiveVisible } = useChannels()
  const isTagRow = isTagAggregateRow(row.original)
  const cells = row.getAllCells()

  const renderCell = (id: string) => {
    const cell = cells.find((c) => c.column.id === id)
    if (!cell || !cell.column.columnDef.cell) {
      return null
    }
    return flexRender(cell.column.columnDef.cell, cell.getContext())
  }

  const groups = parseGroupsList(row.original.group ?? '')

  const reorderCell = reorderEnabled ? renderCell('reorder') : null
  const selectCell = renderCell('select')
  const typeCell = renderCell('type')
  const nameCell = renderCell('name')
  const statusCell = renderCell('status')
  const passageCell = renderCell('passage')
  const actionsCell = renderCell('actions')
  const priorityCell = renderCell('priority')
  const weightCell = renderCell('weight')
  const balanceCell = renderCell('balance')
  const responseCell = renderCell('response_time')
  const testCell = renderCell('test_time')

  const models = isTagRow ? [] : parseModelsList(row.original.models ?? '')
  return (
    <ChannelRowActionsLayoutContext.Provider value='card'>
      <article
        className='cxc-route-card'
        data-state={isSelected ? 'selected' : undefined}
      >
        <header>
          {reorderCell}
          {!isTagRow && selectCell}
          <div className='cxc-route-type'>{typeCell}</div>
          <div className='cxc-route-status'>{statusCell}</div>
          {actionsCell}
        </header>
        <div className='cxc-route-main'>
          <div className='cxc-route-name'>
            <div className='cxc-route-id'>
              {!isTagRow && (
                <span>
                  #{sensitiveVisible ? row.original.id : SENSITIVE_MASK}
                </span>
              )}
              <div>{nameCell}</div>
            </div>
            {!isTagRow && (
              <div className='cxc-route-models'>
                <span>
                  {t('Models')} ·{' '}
                  {sensitiveVisible ? models.length : SENSITIVE_MASK}
                </span>
                {sensitiveVisible &&
                  models.slice(0, 2).map((m) => (
                    <code key={m} title={m}>
                      {m}
                    </code>
                  ))}
                {sensitiveVisible && models.length > 2 && (
                  <span>+{models.length - 2}</span>
                )}
              </div>
            )}
          </div>
          <div className='cxc-route-order'>
            <div data-column-id='priority'>
              <span>{t('Priority')}</span>
              {priorityCell}
            </div>
            <div>
              <span>{t('Weight')}</span>
              {weightCell}
            </div>
          </div>
        </div>
        <StatusBadgeTypeContext.Provider value='text'>
          <dl className='cxc-route-data'>
            <div>
              <dt>{t('Used / Remaining')}</dt>
              <dd>{balanceCell ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('Response')}</dt>
              <dd>{responseCell ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('Last Tested')}</dt>
              <dd>{testCell ?? '—'}</dd>
            </div>
          </dl>
        </StatusBadgeTypeContext.Provider>
        <footer>
          {!isTagRow && passageCell && (
            <>
              <span>{t('Public passage')}</span>
              {passageCell}
              <span className='text-border mx-1'>·</span>
            </>
          )}
          <span>{t('Billing group')}</span>
          {groups.length
            ? groups.map((g) => (
                <GroupBadge
                  key={g}
                  group={g}
                  label={sensitiveVisible ? undefined : SENSITIVE_MASK}
                  size='sm'
                />
              ))
            : '—'}
        </footer>
      </article>
    </ChannelRowActionsLayoutContext.Provider>
  )
}

/**
 * Memoized so each card only re-renders when its own react-table row reference
 * changes, instead of every card re-rendering whenever the parent table state
 * (filters, pagination, sensitive toggle, etc.) updates.
 */
export const ChannelCard = memo(ChannelCardComponent)
