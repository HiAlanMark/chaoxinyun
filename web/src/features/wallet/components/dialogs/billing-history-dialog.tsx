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
import {
  Search,
  ChevronLeft,
  ChevronRight,
  ReceiptText,
  RefreshCw,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import { StatusBadge } from '@/components/status-badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatQuota } from '@/lib/format'

import { useBillingHistory } from '../../hooks/use-billing-history'
import { formatCurrency } from '../../lib'
import {
  getStatusConfig,
  getPaymentMethodName,
  formatTimestamp,
} from '../../lib/billing'
import type { TopupRecord } from '../../types'

function creditedAmount(record: TopupRecord) {
  if (record.currency === 'CNY') return formatCurrency(record.amount)
  if (record.payment_provider === 'creem') return formatQuota(record.amount)
  return formatCurrencyFromUSD(record.amount, {
    digitsLarge: 2,
    digitsSmall: 2,
    abbreviate: false,
  })
}

export function BillingHistory({
  onCompleted,
}: {
  onCompleted?: () => Promise<void>
}) {
  const { t } = useTranslation()
  const {
    records,
    total,
    page,
    pageSize,
    keyword,
    status,
    handleStatusChange,
    failed,
    refresh,
    loading,
    completing,
    isAdmin,
    handlePageChange,
    handlePageSizeChange,
    handleSearch,
    handleCompleteOrder,
  } = useBillingHistory()

  const [confirmTradeNo, setConfirmTradeNo] = useState<string | null>(null)

  const totalPages = Math.ceil(total / pageSize)
  const emptyMessage =
    keyword || status !== 'all'
      ? t('Try adjusting your search')
      : t('Your transaction history will appear here')

  const handleConfirmComplete = async () => {
    if (confirmTradeNo) {
      const success = await handleCompleteOrder(confirmTradeNo)
      if (success) {
        setConfirmTradeNo(null)
        await onCompleted?.()
      }
    }
  }

  return (
    <>
      <section
        className='cxc-ledger cxc-panel'
        aria-label={t('Top-up history')}
        aria-busy={loading}
      >
        <header>
          <div>
            <h2>{t('Top-up history')}</h2>
            <p>
              {isAdmin
                ? t('Orders for all platform accounts')
                : t('Orders for this account in the last 30 days')}
            </p>
          </div>
          <Button
            variant='outline'
            size='sm'
            onClick={() => void refresh()}
            disabled={loading}
          >
            <RefreshCw />
            {t('Refresh')}
          </Button>
        </header>
        <div className='cxc-ledger-filters'>
          <div className='relative'>
            <Search size={16} />
            <Input
              type='search'
              placeholder={t('Search by order number...')}
              aria-label={t('Order number')}
              value={keyword}
              maxLength={128}
              onChange={(e) => handleSearch(e.target.value)}
            />
          </div>
          <CloudSelect
            label={t('Order status')}
            options={[
              { value: 'all', label: t('All statuses') },
              ...(['success', 'pending', 'expired', 'failed'] as const).map(
                (value) => ({ value, label: t(getStatusConfig(value).label) })
              ),
            ]}
            value={status}
            onChange={handleStatusChange}
          />
          <CloudSelect
            label={t('Rows per page')}
            value={String(pageSize)}
            options={[10, 20, 50, 100].map((n) => ({
              value: String(n),
              label: t('{{count}} per page', { count: n }),
            }))}
            onChange={(v) => handlePageSizeChange(Number(v))}
          />
        </div>
        <div className='cxc-record-table cxc-ledger-table'>
          <Table aria-label={t('Top-up history')}>
            <TableHeader>
              <TableRow>
                <TableHead scope='col'>{t('Order number')}</TableHead>
                <TableHead scope='col'>{t('Payment Method')}</TableHead>
                <TableHead scope='col' className='cxc-record-amount'>
                  {t('Top-up amount')}
                </TableHead>
                <TableHead scope='col' className='cxc-record-amount'>
                  {t('Order value')}
                </TableHead>
                <TableHead scope='col'>{t('Order status')}</TableHead>
                {isAdmin && (
                  <TableHead scope='col' className='cxc-record-action'>
                    {t('Actions')}
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading
                ? [1, 2, 3, 4].map((row) => (
                    <TableRow key={row}>
                      <TableCell colSpan={isAdmin ? 6 : 5}>
                        <Skeleton className='h-6 w-full' />
                      </TableCell>
                    </TableRow>
                  ))
                : records.map((record) => {
                    const config = getStatusConfig(record.status)
                    return (
                      <TableRow key={record.id}>
                        <TableCell>
                          <div className='cxc-trade-code'>
                            <code>{record.trade_no}</code>
                            <CopyButton
                              aria-label={t('Copy order number')}
                              tooltip={t('Copy order number')}
                              value={record.trade_no}
                            />
                          </div>
                          <small>
                            {formatTimestamp(record.create_time)}
                            {isAdmin && record.user_id != null && (
                              <span>
                                {t('User ID')} {record.user_id}
                              </span>
                            )}
                          </small>
                        </TableCell>
                        <TableCell data-name={t('Payment Method')}>
                          {getPaymentMethodName(record.payment_method, t)}
                        </TableCell>
                        <TableCell
                          className='cxc-record-amount'
                          data-name={t('Top-up amount')}
                        >
                          {creditedAmount(record)}
                        </TableCell>
                        <TableCell
                          className='cxc-record-amount'
                          data-name={t('Order value')}
                        >
                          <strong>
                            {record.currency === 'CNY' ||
                            !record.payment_provider ||
                            record.payment_provider === 'epay'
                              ? formatCurrency(record.money)
                              : formatCurrencyFromUSD(record.money, {
                                  abbreviate: false,
                                })}
                          </strong>
                        </TableCell>
                        <TableCell data-name={t('Order status')}>
                          <StatusBadge
                            label={t(config.label)}
                            variant={config.variant}
                            showDot
                            copyable={false}
                          />
                        </TableCell>
                        {isAdmin && (
                          <TableCell className='cxc-record-action'>
                            {record.status === 'pending' &&
                            record.payment_provider !== 'alipay_direct' ? (
                              <Button
                                size='sm'
                                variant='outline'
                                onClick={() =>
                                  setConfirmTradeNo(record.trade_no)
                                }
                                disabled={completing}
                              >
                                {t('Complete Order')}
                              </Button>
                            ) : null}
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
            </TableBody>
          </Table>
          {!loading && !records.length && (
            <div role='status' className='cxc-ledger-empty'>
              <ReceiptText size={36} />
              <h3>
                {failed
                  ? t('Failed to load billing history')
                  : t('No billing records found')}
              </h3>
              <p>
                {failed
                  ? t('Please retry or check your connection.')
                  : emptyMessage}
              </p>
              {(!!keyword || status !== 'all') && (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => {
                    handleSearch('')
                    handleStatusChange('all')
                  }}
                >
                  {t('Reset filters')}
                </Button>
              )}
            </div>
          )}
        </div>
        {!loading && total > 0 && (
          <footer>
            <span>{t('{{count}} orders', { count: total })}</span>
            <div>
              <Button
                variant='outline'
                size='icon-sm'
                aria-label={t('Previous page')}
                disabled={page <= 1}
                onClick={() => handlePageChange(page - 1)}
              >
                <ChevronLeft />
              </Button>
              <span>
                {page} / {Math.max(1, totalPages)}
              </span>
              <Button
                variant='outline'
                size='icon-sm'
                aria-label={t('Next page')}
                disabled={page >= totalPages}
                onClick={() => handlePageChange(page + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </footer>
        )}
      </section>

      {/* Confirm Complete Order Dialog */}
      <AlertDialog
        open={!!confirmTradeNo}
        onOpenChange={(open) => !open && setConfirmTradeNo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Complete Order')}</AlertDialogTitle>
            <AlertDialogDescription>
              <code className='block break-all'>{confirmTradeNo}</code>
              {t(
                'Are you sure you want to manually complete this order? The user will be credited with the corresponding quota.'
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>
              {t('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault()
                void handleConfirmComplete()
              }}
              disabled={completing}
            >
              {completing ? t('Processing...') : t('Confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
