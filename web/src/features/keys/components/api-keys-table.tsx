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
import {
  flexRender,
  type Row,
  type Table as TanstackTable,
} from '@tanstack/react-table'
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Search,
  Columns3,
  RotateCcw,
  CircleAlert,
  KeyRound,
} from 'lucide-react'
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import {
  DataTablePagination,
  TableEmptyContent,
  DISABLED_ROW_MOBILE,
  useDataTable,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
} from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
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
const API_KEYS_SKELETON_IDS = Array.from(
  { length: 5 },
  (_, index) => `api-key-mobile-skeleton-${index + 1}`
)

const coreWidths = {
  select: 46,
  name: 136,
  key: 204,
  status: 88,
  actions: 130,
}
const baseWidth = Object.values(coreWidths).reduce(
  (sum, width) => sum + width,
  0
)

function keyCell(row: Row<ApiKey>, id: string) {
  const cell = row.getAllCells().find((item) => item.column.id === id)
  return cell && flexRender(cell.column.columnDef.cell, cell.getContext())
}

function isDisabledApiKeyRow(apiKey: ApiKey) {
  return apiKey.status !== API_KEY_STATUS.ENABLED
}

function ApiKeysMobileSkeleton() {
  return (
    <div className='min-w-0 space-y-3'>
      {API_KEYS_SKELETON_IDS.map((id) => (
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
  emptyState,
}: {
  table: TanstackTable<ApiKey>
  isLoading: boolean
  now: number
  emptyState: ReactNode
}) {
  const { t } = useTranslation()
  const rows = table.getRowModel().rows

  if (isLoading) return <ApiKeysMobileSkeleton />

  if (!rows.length) return emptyState

  return (
    <div className='cxc-key-cards'>
      {rows.map((row) => {
        const apiKey = row.original
        const statusConfig = API_KEY_STATUSES[apiKey.status]
        return (
          <div
            key={row.id}
            role='article'
            aria-label={apiKey.name}
            data-selected={row.getIsSelected()}
            className={cn(
              'cxc-key-card min-w-0 text-xs leading-4',
              isDisabledApiKeyRow(apiKey) && DISABLED_ROW_MOBILE
            )}
          >
            <div className='cxc-key-card-title'>
              {keyCell(row, 'select')}
              <strong>{apiKey.name}</strong>
              {statusConfig && (
                <StatusBadge
                  label={t(statusConfig.label)}
                  variant={statusConfig.variant}
                  showDot
                  copyable={false}
                  className='shrink-0 px-0 text-xs font-normal'
                />
              )}
            </div>

            <div className='cxc-key-card-tools'>
              <ApiKeyCell apiKey={apiKey} />
              <DataTableRowActions row={row} />
            </div>
            <div className='min-w-0 space-y-3 py-1'>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='min-w-0 flex-1'>{keyCell(row, 'group')}</div>
                <div className='shrink-0'>{keyCell(row, 'channel_id')}</div>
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
                {keyCell(row, 'expired_time')}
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
  const compact = useMediaQuery('(max-width: 849px)')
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
  // Fit the grid to the panel itself, including when the sidebar changes width.
  const [gridWidth, setGridWidth] = useState(0)
  const measureGrid = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    const measure = () => setGridWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const optionalColumns = [
    { id: 'expired_time', label: t('Expiry time'), width: 110 },
    { id: 'activity_time', label: t('Last used'), width: 188 },
    { id: 'channel_id', label: t('Bound passage'), width: 184 },
    { id: 'creator', label: t('Creator'), width: 110 },
    { id: 'allow_ips', label: t('IP settings'), width: 108 },
    { id: 'model_limits', label: t('Model access'), width: 122 },
  ]
  // Keep explicitly enabled columns. Changes in available width never overwrite
  // the user's saved preferences. Unpinned fields move to the disclosure.
  let minimumWidth = baseWidth
  const shown = new Set<string>()
  for (const column of optionalColumns) {
    if (visibility[column.id] === true) {
      shown.add(column.id)
      minimumWidth += column.width
    }
  }
  for (const column of optionalColumns) {
    if (visibility[column.id] !== undefined) continue
    if (gridWidth && minimumWidth + column.width > gridWidth) continue
    shown.add(column.id)
    minimumWidth += column.width
  }
  const visibleColumns = optionalColumns.filter(({ id }) => shown.has(id))
  const details = optionalColumns.filter(
    ({ id }) =>
      id !== 'activity_time' && !shown.has(id) && visibility[id] !== false
  )
  const hasFilters = shouldSearch || statuses.length > 0
  const clearFilters = () => {
    setDraft({ from: globalFilter, text: '' })
    void navigate({
      replace: true,
      search: (prev) => ({
        ...prev,
        filter: undefined,
        token: undefined,
        status: undefined,
        page: undefined,
      }),
    })
  }
  const selectedStatus = API_KEY_STATUS_OPTIONS.find(
    (option) => option.value === statuses[0]
  )
  let statusLabel = t('All')
  if (statuses.length === 1 && selectedStatus) {
    statusLabel = t(selectedStatus.label)
  } else if (statuses.length) {
    statusLabel = `${statuses.length}/${API_KEY_STATUS_OPTIONS.length}`
  }
  const toggleStatus = (next: string[]) => {
    const filters = columnFilters.filter((c) => c.id !== 'status')
    onColumnFiltersChange(
      next.length ? [...filters, { id: 'status', value: next }] : filters
    )
  }
  const head = table
    .getHeaderGroups()[0]
    ?.headers.find((h) => h.column.id === 'select')
  const emptyState = (
    <TableEmptyContent
      icon={
        hasFilters ? (
          <Search aria-hidden='true' />
        ) : (
          <KeyRound aria-hidden='true' />
        )
      }
      title={hasFilters ? t('No matching keys') : t('No API keys')}
      description={
        hasFilters
          ? t('Try adjusting your search')
          : t('Use a separate API key for each project or environment.')
      }
    >
      {hasFilters && (
        <Button variant='outline' onClick={clearFilters}>
          <RotateCcw aria-hidden='true' />
          {t('Clear filters')}
        </Button>
      )}
    </TableEmptyContent>
  )
  const columnCount = 5 + visibleColumns.length
  return (
    <>
      <div className='cxc-keys-tools'>
        <InputGroup className='cxc-key-search'>
          <InputGroupInput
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
          <InputGroupAddon>
            <Search aria-hidden='true' />
          </InputGroupAddon>
        </InputGroup>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={
              <Button
                variant='outline'
                className='cxc-key-combo'
                data-filtered={statuses.length > 0}
              />
            }
          >
            <span>{t('Validity')}</span>
            <strong>{statusLabel}</strong>
            <ChevronDown aria-hidden='true' size={14} />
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
        {!compact && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant='outline'
                  className='cxc-key-columns'
                  size='icon'
                  title={t('Toggle columns')}
                  aria-label={t('Toggle columns')}
                />
              }
            >
              <Columns3 aria-hidden='true' />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align='end'
              className='cxc-pop cxc-key-validity'
            >
              {optionalColumns.map(({ id, label }) => (
                <DropdownMenuCheckboxItem
                  closeOnClick={false}
                  checked={shown.has(id)}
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
        )}
        <Button className='cxc-key-create' onClick={() => setOpen('create')}>
          <Plus aria-hidden='true' />
          {t('Create API Key')}
        </Button>
      </div>
      {tokenFilter && (
        <Button
          variant='link'
          className='self-start'
          onClick={() =>
            onColumnFiltersChange(
              columnFilters.filter((c) => c.id !== '_tokenSearch')
            )
          }
        >
          {t('Clear key filter')}
        </Button>
      )}

      {isError && (
        <div className='cxc-key-empty' role='alert'>
          <CircleAlert aria-hidden='true' className='text-destructive' />
          {t(
            shouldSearch
              ? ERROR_MESSAGES.SEARCH_FAILED
              : ERROR_MESSAGES.LOAD_FAILED
          )}
          <Button variant='outline' onClick={() => void refetch()}>
            {t('Retry')}
          </Button>
        </div>
      )}
      {!isError && compact && (
        <div className='cxc-key-mobile' aria-busy={isFetching}>
          <ApiKeysMobileList
            table={table}
            isLoading={isLoading}
            now={now}
            emptyState={emptyState}
          />
        </div>
      )}
      {!isError && !compact && (
        <div
          ref={measureGrid}
          className='cxc-key-datagrid'
          data-slot='data-table-scroll'
          aria-busy={isFetching}
        >
          <Table
            withContainer={false}
            aria-label={t('API key management')}
            style={{ minWidth: minimumWidth }}
          >
            <TableHeader>
              <TableRow>
                <TableHead
                  scope='col'
                  data-column-id='select'
                  style={{ width: coreWidths.select }}
                >
                  {rows.length > 0 &&
                    head &&
                    flexRender(head.column.columnDef.header, head.getContext())}
                </TableHead>
                <TableHead scope='col' data-column-id='name'>
                  {t('Key name')}
                </TableHead>
                <TableHead
                  scope='col'
                  data-column-id='key'
                  style={{ width: coreWidths.key }}
                >
                  {t('API Key')}
                </TableHead>
                <TableHead
                  scope='col'
                  data-column-id='status'
                  style={{ width: coreWidths.status }}
                >
                  {t('Status')}
                </TableHead>
                {visibleColumns.map(({ id, label, width }) => (
                  <TableHead
                    scope='col'
                    data-column-id={id}
                    key={id}
                    style={{ width }}
                  >
                    {label}
                  </TableHead>
                ))}
                <TableHead
                  scope='col'
                  data-column-id='actions'
                  style={{ width: coreWidths.actions }}
                  className='cxc-pinned-right'
                >
                  {t('Actions')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!rows.length && !isLoading && (
                <TableRow>
                  <TableCell
                    colSpan={columnCount}
                    className='cxc-table-empty'
                    aria-live='polite'
                  >
                    {emptyState}
                  </TableCell>
                </TableRow>
              )}
              {isLoading &&
                API_KEYS_SKELETON_IDS.map((id) => (
                  <TableRow key={id} aria-hidden='true'>
                    <TableCell colSpan={columnCount}>
                      <Skeleton className='h-5 w-full' />
                    </TableCell>
                  </TableRow>
                ))}
              {rows.map((row) => {
                const k = row.original
                const isOpen = expanded === k.id
                const detailId = `key-detail-${row.id}`
                const optionalCell = (id: string) => {
                  if (id === 'creator') {
                    return (
                      <span className='cxc-truncate' title={creator}>
                        {creator}
                      </span>
                    )
                  }
                  if (id !== 'activity_time') return keyCell(row, id)
                  if (
                    k.accessed_time <= 0 ||
                    k.accessed_time < k.created_time
                  ) {
                    return t('Not used yet')
                  }
                  const accessed = new Date(k.accessed_time * 1000)
                  return (
                    <time dateTime={accessed.toISOString()}>
                      {accessed.toLocaleString(locale)}
                    </time>
                  )
                }
                return (
                  <Fragment key={row.id}>
                    <TableRow
                      data-state={row.getIsSelected() ? 'selected' : undefined}
                      data-open={isOpen}
                    >
                      <TableCell data-column-id='select'>
                        {keyCell(row, 'select')}
                      </TableCell>
                      <TableCell data-column-id='name'>
                        <Button
                          variant='ghost'
                          className='cxc-key-name'
                          aria-expanded={isOpen}
                          aria-controls={isOpen ? detailId : undefined}
                          onClick={() => setExpanded(isOpen ? null : k.id)}
                        >
                          <ChevronRight aria-hidden='true' />
                          <span className='cxc-truncate' title={k.name}>
                            {k.name}
                          </span>
                        </Button>
                      </TableCell>
                      <TableCell data-column-id='key'>
                        {keyCell(row, 'key')}
                      </TableCell>
                      <TableCell data-column-id='status'>
                        {keyCell(row, 'status')}
                      </TableCell>
                      {visibleColumns.map(({ id }) => (
                        <TableCell data-column-id={id} key={id}>
                          {optionalCell(id)}
                        </TableCell>
                      ))}
                      <TableCell
                        data-column-id='actions'
                        className='cxc-pinned-right'
                      >
                        {keyCell(row, 'actions')}
                      </TableCell>
                    </TableRow>
                    {isOpen && (
                      <TableRow className='cxc-key-detail'>
                        <TableCell colSpan={columnCount} id={detailId}>
                          <div className='cxc-key-insights'>
                            <div>
                              <span>{t('Quota')}</span>
                              {keyCell(row, 'quota')}
                            </div>
                            <div>
                              <span>{t('Group')}</span>
                              {keyCell(row, 'group')}
                            </div>
                            <div>{keyCell(row, 'activity_time')}</div>
                            {details.map(({ id, label }) => (
                              <div key={id}>
                                <span>{label}</span>
                                {optionalCell(id)}
                              </div>
                            ))}
                          </div>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {!isError && rows.length > 0 && (
        <div className='cxc-key-pagination'>
          <DataTablePagination table={table} compact={compact} />
        </div>
      )}
      <DataTableBulkActions table={table} />
    </>
  )
}
