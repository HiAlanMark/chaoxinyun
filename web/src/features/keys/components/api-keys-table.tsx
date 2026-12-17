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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { flexRender, type Table as TanstackTable } from '@tanstack/react-table'
import { ChevronDown, ChevronRight, Plus, Search, Columns3 } from 'lucide-react'
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import {
  DataTablePagination,
  DISABLED_ROW_MOBILE,
  useDataTable,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyBox } from '@/features/cxy-console/art'
import { effectiveKeys } from '@/features/cxy-console/key-state'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { toIntlLocale } from '@/i18n/languages'
import { createServerError } from '@/lib/server-error-message'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { searchApiKeys } from '../api'
import {
  API_KEY_STATUS,
  API_KEY_STATUS_OPTIONS,
  API_KEY_STATUSES,
  ERROR_MESSAGES,
} from '../constants'
import type { ApiKey } from '../types'
import { ApiKeyQuotaCell } from './api-key-quota-cell'
import { ApiKeyActivityCell } from './api-key-timestamp-cell'
import {
  ApiKeyCell,
  ModelLimitsCell,
  IpRestrictionsCell,
} from './api-keys-cells'
import { useApiKeysColumns } from './api-keys-columns'
import { useApiKeys } from './api-keys-provider'
import { DataTableBulkActions } from './data-table-bulk-actions'
import { DataTableRowActions } from './data-table-row-actions'

const route = getRouteApi('/_authenticated/keys/')
const API_KEYS_MOBILE_SKELETON_IDS = Array.from(
  { length: 5 },
  (_, index) => `api-key-mobile-skeleton-${index + 1}`
)

function isDisabledApiKeyRow(apiKey: ApiKey) {
  return apiKey.status !== API_KEY_STATUS.ENABLED
}

function ApiKeysMobileSkeleton() {
  return (
    <div className='min-w-0 space-y-3'>
      {API_KEYS_MOBILE_SKELETON_IDS.map((id) => (
        <div
          key={id}
          className='border-border/60 bg-card space-y-2 rounded-xl border p-3.5'
        >
          <div className='flex items-center justify-between'>
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-5 w-16 rounded-md' />
          </div>
          <div className='flex items-center justify-between gap-3'>
            <Skeleton className='h-7 w-44' />
            <Skeleton className='h-8 w-16' />
          </div>
          <Skeleton className='h-3 w-28' />
        </div>
      ))}
    </div>
  )
}

function ApiKeysMobileList({
  table,
  isLoading,
  now,
  filtered,
}: {
  table: TanstackTable<ApiKey>
  isLoading: boolean
  now: number
  filtered: boolean
}) {
  const { t } = useTranslation()
  const rows = table.getRowModel().rows

  if (isLoading) return <ApiKeysMobileSkeleton />

  if (!rows.length) {
    return (
      <EmptyBox label={filtered ? t('No matching keys') : t('No API keys')} />
    )
  }

  return (
    <div className='min-w-0 space-y-3'>
      {rows.map((row) => {
        const apiKey = row.original
        const statusConfig = API_KEY_STATUSES[apiKey.status]
        const groupCell = row
          .getAllCells()
          .find((cell) => cell.column.id === 'group')
        const expiryCell = row
          .getAllCells()
          .find((cell) => cell.column.id === 'expired_time')

        return (
          <div
            key={row.id}
            role='article'
            aria-label={apiKey.name}
            className={cn(
              'border-border/60 bg-card min-w-0 space-y-2 rounded-xl border p-3.5 text-xs leading-4',
              isDisabledApiKeyRow(apiKey) && DISABLED_ROW_MOBILE
            )}
          >
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <div className='text-sm leading-5 font-semibold break-words'>
                  {apiKey.name}
                </div>
              </div>
              {statusConfig && (
                <StatusBadge
                  label={t(statusConfig.label)}
                  variant={statusConfig.variant}
                  copyable={false}
                  className='shrink-0 px-0 text-xs font-normal'
                />
              )}
            </div>

            <div className='flex min-w-0 items-center justify-between gap-2'>
              <div className='min-w-0 flex-1 [&_button:first-child]:max-w-full [&_button:first-child]:truncate [&_button:first-child]:px-0'>
                <ApiKeyCell apiKey={apiKey} />
              </div>
              <DataTableRowActions row={row} />
            </div>

            <div className='min-w-0 space-y-3 py-1'>
              <div className='min-w-0'>
                {groupCell &&
                  flexRender(
                    groupCell.column.columnDef.cell,
                    groupCell.getContext()
                  )}
              </div>
              <ApiKeyQuotaCell apiKey={apiKey} now={now} variant='card' />
            </div>

            <div className='flex flex-wrap items-center gap-x-5 gap-y-1'>
              <ModelLimitsCell apiKey={apiKey} detailsTrigger='click' />
              <IpRestrictionsCell apiKey={apiKey} detailsTrigger='click' />
            </div>

            <div className='grid grid-cols-3 items-start gap-3 border-t pt-2'>
              <div className='col-span-2 min-w-0'>
                <ApiKeyActivityCell
                  apiKey={apiKey}
                  now={now}
                  layout='columns'
                />
              </div>
              <div className='min-w-0 space-y-1 [&_[data-slot=status-badge]]:text-xs [&_[data-slot=status-badge]]:font-normal'>
                <div className='text-muted-foreground'>{t('Expires')}</div>
                {expiryCell &&
                  flexRender(
                    expiryCell.column.columnDef.cell,
                    expiryCell.getContext()
                  )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function ApiKeysTable() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const compact = useMediaQuery('(max-width: 1099px)')
  const { refreshTrigger, setOpen } = useApiKeys()
  const user = useAuthStore((s) => s.auth.user)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [order, setOrder] = useState('recent')
  const creator = user?.display_name || user?.username || '—'
  const [now, setNow] = useState(() => Date.now())
  const columns = useApiKeysColumns(now)

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now())
    }, 30_000)

    return () => window.clearInterval(intervalId)
  }, [])

  const search = route.useSearch()
  const navigate = route.useNavigate()
  const globalFilter = search.filter ?? ''
  const {
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search,
    navigate,
    pagination: { defaultPage: 1, defaultPageSize: 20 },
    globalFilter: { enabled: false },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: '_tokenSearch', searchKey: 'token', type: 'string' },
    ],
  })

  const [draft, setDraft] = useState({ from: globalFilter, text: globalFilter })
  const [composing, setComposing] = useState(false)
  if (draft.from !== globalFilter) {
    setDraft({ from: globalFilter, text: globalFilter })
  }
  const tokenFilter = String(
    columnFilters.find((c) => c.id === '_tokenSearch')?.value ?? ''
  )
  const statuses = (columnFilters.find((c) => c.id === 'status')?.value ??
    []) as string[]
  const needle = globalFilter?.trim().toLowerCase() || ''
  const keyword = [user?.username, creator].some((value) =>
    value?.toLowerCase().includes(needle)
  )
    ? ''
    : globalFilter
  const shouldSearch = Boolean(needle || tokenFilter)
  useEffect(() => {
    // Wait for an IME selection before searching. Keep browser history free
    // of each intermediate spelling and reset paging on a completed query.
    if (
      composing ||
      draft.from !== globalFilter ||
      draft.text.trim() === globalFilter
    ) {
      return
    }
    const id = window.setTimeout(() => {
      void navigate({
        replace: true,
        search: (prev) => ({
          ...prev,
          page: undefined,
          filter: draft.text.trim() || undefined,
        }),
      })
    }, 350)
    return () => window.clearTimeout(id)
  }, [draft, globalFilter, navigate, composing])
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: [
      'keys',
      user?.id,
      pagination.pageIndex + 1,
      pagination.pageSize,
      keyword,
      tokenFilter,
      statuses,
      order,
      refreshTrigger,
    ],
    queryFn: async () => {
      const result = await searchApiKeys({
        keyword,
        token: tokenFilter,
        status: statuses,
        order,
        containsName: true,
        p: pagination.pageIndex + 1,
        size: pagination.pageSize,
      })
      if (!result.success) {
        throw createServerError(
          result,
          t(
            shouldSearch
              ? ERROR_MESSAGES.SEARCH_FAILED
              : ERROR_MESSAGES.LOAD_FAILED
          )
        )
      }

      return {
        items: result.data?.items || [],
        total: result.data?.total || 0,
      }
    },
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === user?.id ? previousData : undefined,
  })

  const apiKeys = useMemo(
    () => effectiveKeys(data?.items || [], Math.floor(now / 1000)),
    [data, now]
  )

  const { table } = useDataTable({
    data: apiKeys,
    columns,
    enableRowSelection: true,
    columnVisibilityStorageKey: 'api-keys:column-visibility',
    columnFilters,
    getRowId: (row) => String(row.id),
    manualFiltering: true,
    globalFilter,
    pagination,
    globalFilterFn: () => true,
    onPaginationChange,
    onColumnFiltersChange,
    manualPagination: true,
    totalCount: data?.total || 0,
    ensurePageInRange,
  })

  const rows = table.getRowModel().rows
  const visibility = table.getState().columnVisibility
  useEffect(() => {
    // Restore the old hidden-by-default dates without discarding user settings.
    if (
      visibility.activity_time === undefined &&
      visibility.created_time === false &&
      visibility.accessed_time === false &&
      visibility.expired_time === false
    ) {
      table.setColumnVisibility((prev) => ({
        ...prev,
        activity_time: true,
        expired_time: true,
      }))
    }
  }, [visibility, table])
  const optionalColumns = [
    ['creator', t('Creator')],
    ['expired_time', t('Expiry time')],
    ['activity_time', t('Last used')],
    ['allow_ips', t('IP settings')],
    ['model_limits', t('Model access')],
  ]
  const toggleStatus = (next: string[]) => {
    const filters = columnFilters.filter((c) => c.id !== 'status')
    onColumnFiltersChange(
      next.length ? [...filters, { id: 'status', value: next }] : filters
    )
  }
  const head = table
    .getHeaderGroups()[0]
    ?.headers.find((h) => h.column.id === 'select')
  return (
    <>
      <div className='cxc-keys-tools'>
        <label className='cxc-query'>
          <Search size={17} />
          <input
            type='search'
            value={draft.text}
            autoComplete='off'
            placeholder={t('Search by creator or key name')}
            aria-label={t('Search by creator or key name')}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={(e) => {
              setDraft({ from: globalFilter, text: e.currentTarget.value })
              setComposing(false)
            }}
            onChange={(e) =>
              setDraft({ from: globalFilter, text: e.target.value })
            }
          />
        </label>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={<button type='button' className='cxc-key-combo' />}
          >
            <span>{t('Validity')}</span>
            {statuses.length ? (
              <strong>
                {statuses.map((s) => (
                  <i data-status={s} key={s} />
                ))}
                {statuses.length}/4
              </strong>
            ) : (
              <strong>{t('All')}</strong>
            )}
            <ChevronDown size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align='start'
            className='cxc-pop cxc-key-validity'
          >
            <DropdownMenuCheckboxItem
              checked={!statuses.length}
              onCheckedChange={() => toggleStatus([])}
            >
              {t('All')}
            </DropdownMenuCheckboxItem>
            {API_KEY_STATUS_OPTIONS.map((opt) => (
              <DropdownMenuCheckboxItem
                closeOnClick={false}
                key={opt.value}
                checked={statuses.includes(opt.value)}
                onCheckedChange={(checked) =>
                  toggleStatus(
                    checked
                      ? [...statuses, opt.value]
                      : statuses.filter((v) => v !== opt.value)
                  )
                }
              >
                <i data-status={opt.value} />
                {t(opt.label)}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <CloudSelect
          className='cxc-key-combo cxc-key-order'
          label={t('Sort by')}
          prefix={t('Sort by')}
          value={order}
          onChange={(value) => {
            setOrder(value)
            table.setPageIndex(0)
          }}
          options={[
            { value: 'recent', label: t('Last used') },
            { value: 'created', label: t('Creation time') },
            { value: 'expiry', label: t('Expiry time') },
            { value: 'name', label: t('Key name') },
          ]}
        />
        <button
          type='button'
          className='cxc-primary'
          onClick={() => setOpen('create')}
        >
          <Plus size={17} />
          {t('Create API Key')}
        </button>
      </div>
      {tokenFilter && (
        <button
          type='button'
          className='cxc-link'
          onClick={() =>
            onColumnFiltersChange(
              columnFilters.filter((c) => c.id !== '_tokenSearch')
            )
          }
        >
          {t('Clear key filter')}
        </button>
      )}
      {isError ? (
        <div className='cxc-blank' role='alert'>
          {t(ERROR_MESSAGES.LOAD_FAILED)}
          <button
            type='button'
            className='cxc-outline'
            onClick={() => void refetch()}
          >
            {t('Retry')}
          </button>
        </div>
      ) : (
        <>
          {compact && (
            <div className='cxc-key-mobile'>
              <ApiKeysMobileList
                table={table}
                isLoading={isLoading}
                now={now}
                filtered={shouldSearch || statuses.length > 0}
              />
            </div>
          )}
          {!compact && (
            <div className='cxc-key-datagrid' aria-busy={isFetching}>
              <table aria-label={t('API key management')}>
                <thead>
                  <tr>
                    <th>
                      {rows.length > 0 &&
                        head &&
                        flexRender(
                          head.column.columnDef.header,
                          head.getContext()
                        )}
                    </th>
                    <th>{t('Key name')}</th>
                    <th>{t('API Key')}</th>
                    {optionalColumns.map(([id, label]) => (
                      <th key={id} hidden={visibility[id] === false}>
                        {label}
                      </th>
                    ))}
                    <th>
                      <div className='cxc-key-actions'>
                        {t('Actions')}
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type='button'
                                aria-label={t('Toggle columns')}
                              />
                            }
                          >
                            <Columns3 size={15} />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align='end'
                            className='cxc-pop cxc-key-validity'
                          >
                            {optionalColumns.map(([id, label]) => (
                              <DropdownMenuCheckboxItem
                                closeOnClick={false}
                                checked={visibility[id] !== false}
                                key={id}
                                onCheckedChange={(show) =>
                                  table.setColumnVisibility((previous) => ({
                                    ...previous,
                                    [id]: show,
                                  }))
                                }
                              >
                                {label}
                              </DropdownMenuCheckboxItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const k = row.original
                    const render = (id: string) => {
                      const cell = row
                        .getAllCells()
                        .find((c) => c.column.id === id)
                      return (
                        cell &&
                        flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )
                      )
                    }
                    const isOpen = expanded === k.id
                    return (
                      <Fragment key={row.id}>
                        <tr data-selected={row.getIsSelected()}>
                          <td>{render('select')}</td>
                          <td>
                            <button
                              type='button'
                              className='cxc-key-name'
                              aria-expanded={isOpen}
                              onClick={() => setExpanded(isOpen ? null : k.id)}
                            >
                              <ChevronRight size={14} />
                              <span className='cxc-truncate' title={k.name}>
                                {k.name}
                              </span>
                            </button>
                            {render('status')}
                          </td>
                          <td>{render('key')}</td>
                          <td hidden={visibility.creator === false}>
                            <span className='cxc-truncate' title={creator}>
                              {creator}
                            </span>
                          </td>
                          <td hidden={visibility.expired_time === false}>
                            {render('expired_time')}
                          </td>
                          <td hidden={visibility.activity_time === false}>
                            {k.accessed_time > 0 &&
                            k.accessed_time >= k.created_time ? (
                              <time
                                dateTime={new Date(
                                  k.accessed_time * 1000
                                ).toISOString()}
                              >
                                {new Date(
                                  k.accessed_time * 1000
                                ).toLocaleString(locale)}
                              </time>
                            ) : (
                              t('Not used yet')
                            )}
                          </td>
                          <td hidden={visibility.allow_ips === false}>
                            {render('allow_ips')}
                          </td>
                          <td hidden={visibility.model_limits === false}>
                            {render('model_limits')}
                          </td>
                          <td>{render('actions')}</td>
                        </tr>
                        {isOpen && (
                          <tr className='cxc-key-detail'>
                            <td
                              colSpan={
                                4 +
                                optionalColumns.filter(
                                  ([id]) => visibility[id] !== false
                                ).length
                              }
                            >
                              <div>
                                <div>
                                  <span>{t('Quota')}</span>
                                  {render('quota')}
                                </div>
                                <div>
                                  <span>{t('Group')}</span>
                                  {render('group')}
                                </div>
                                <div>{render('activity_time')}</div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              {isLoading ? (
                <div className='cxc-blank' role='status'>
                  {t('Loading...')}
                </div>
              ) : (
                !rows.length && (
                  <EmptyBox
                    label={
                      shouldSearch || statuses.length
                        ? t('No matching keys')
                        : t('No API keys')
                    }
                  />
                )
              )}
            </div>
          )}
        </>
      )}
      {rows.length > 0 && (
        <DataTablePagination table={table} compact={compact} />
      )}
      <DataTableBulkActions table={table} />
    </>
  )
}
