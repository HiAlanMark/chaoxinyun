import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FolderOpen,
  Upload,
  HardDrive,
  Image as Picture,
  Film,
  Music,
  ArrowDownToLine,
  Clock3,
  RefreshCw,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toIntlLocale } from '@/i18n/languages'
import { formatLocalCurrencyAmount } from '@/lib/currency'
import { formatNumber } from '@/lib/format'
import { useAuthStore } from '@/stores/auth-store'

import {
  type Asset,
  type Filters,
  type Library,
  GB,
  outbound,
  readLibrary,
} from './api'
import { Billing } from './billing'
import { type Editor, MediaDialog } from './dialogs'
import { Reconciliation } from './reconciliation'

import './library.css'

function Overview({ data }: { data: Library }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const now = data.now
  const active = (data.grants || []).filter((g) => g.expires_at > now)
  const paid = active.reduce((n, g) => n + g.blocks * 100, 0) * GB
  const today = data.days?.find((d) => d.day === data.today)
  const traffic = today ? outbound(today) : 0
  function volume(n: number) {
    if (n === 0) return '0 B'
    if (n < 1e6) return `${formatNumber(n, locale)} B`
    if (n < GB) return `${formatNumber(n / 1e6, locale)} MB`
    return `${formatNumber(n / GB, locale)} GB`
  }
  return (
    <div className='cxc-media-stats'>
      {[false, true].map((long) => {
        const total = data.totals?.find((t) => t.paid === long)
        const used =
          total?.used ??
          (data.usage || [])
            .filter((s) => !!s.grant_id === long)
            .reduce((n, g) => n + g.used, 0)
        const cap = long ? paid : GB
        const Icon = long ? HardDrive : Clock3
        return (
          <section className='cxc-panel' key={String(long)}>
            <h3>
              <Icon size={18} />
              {long ? t('Long-term storage') : t('Temporary storage')}
            </h3>
            <strong>
              {volume(used)}
              {!data.totals && (
                <small> / {formatNumber(cap / GB, locale)} GB</small>
              )}
            </strong>
            {data.totals ? (
              <p>
                {t('Count')} {formatNumber(total?.count || 0, locale)}
              </p>
            ) : (
              <progress
                aria-label={
                  long ? t('Long-term storage') : t('Temporary storage')
                }
                max={cap || 1}
                value={Math.min(used, cap)}
              />
            )}
          </section>
        )
      })}
      {!data.totals && (
        <section className='cxc-panel'>
          <h3>
            <ArrowDownToLine size={18} />
            {t('Today’s outbound traffic')}
          </h3>
          <strong>{volume(traffic)}</strong>
          <p>
            {t('Estimated fee')}{' '}
            {formatLocalCurrencyAmount(Number(today?.amount_cny ?? 0), {
              digitsSmall: 11,
              digitsLarge: 11,
            })}
          </p>
        </section>
      )}
    </div>
  )
}
function AssetRow({
  asset: a,
  admin,
  edit,
  now,
  paid,
}: {
  asset: Asset
  admin: boolean
  edit: (e: Editor) => void
  now: number
  paid: boolean
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Shanghai',
  })
  const ready = a.status === 'ready'
  const expired = a.expires_at <= now
  const Icon = { image: Picture, video: Film, audio: Music }[a.type]
  return (
    <article className='cxc-media-item'>
      <div className='cxc-media-file'>
        <span>
          <Icon size={22} />
        </span>
        <div>
          <strong title={a.filename}>{a.filename}</strong>
          <p>
            {a.size < 1e6
              ? `${formatNumber(a.size, locale)} B`
              : `${formatNumber(a.size / 1e6, locale)} MB`}{' '}
            {a.width > 0 && ` · ${a.width} × ${a.height}`}{' '}
            {a.duration > 0 && ` · ${formatNumber(a.duration, locale)} s`} ·{' '}
            {a.provider === 'tos'
              ? t('Volcengine TOS')
              : t('Alibaba Cloud OSS')}
          </p>
        </div>
      </div>
      <div>
        <b>
          {a.grant_id
            ? `${t('Long-term storage')} #${a.grant_id}`
            : t('Temporary storage')}
        </b>
        <p>
          {expired ? t('Expired') : t('Expires')}{' '}
          {date.format(a.expires_at * 1000)}
        </p>
      </div>
      <div>
        <b>{admin ? `${t('User ID')} ${a.user_id}` : a.type.toUpperCase()}</b>
        <p>{a.token_id ? `API Key #${a.token_id}` : t('Account shared')}</p>
      </div>
      {!admin && (
        <div className='cxc-media-buttons'>
          {ready && !expired && (
            <>
              <CopyButton
                value={a.id}
                tooltip={t('Copy asset ID')}
                aria-label={t('Copy asset ID')}
              />
              <Button
                size='sm'
                variant='outline'
                onClick={() => edit({ action: 'preview', asset: a })}
              >
                {t('Preview')}
              </Button>
              <Button
                size='sm'
                variant='ghost'
                onClick={() => edit({ action: 'download', asset: a })}
              >
                {t('Download')}
              </Button>
              {!a.grant_id && paid && (
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => edit({ action: 'save', asset: a })}
                >
                  {t('Keep')}
                </Button>
              )}
              <Button
                size='sm'
                variant='ghost'
                onClick={() => edit({ action: 'rename', asset: a })}
              >
                {t('Rename')}
              </Button>
            </>
          )}
          {!ready && !expired && (
            <Button
              size='sm'
              variant='outline'
              onClick={() => edit({ action: 'check', asset: a })}
            >
              {t('Verify upload')}
            </Button>
          )}
          <Button
            size='sm'
            variant='ghost'
            className='text-destructive'
            onClick={() => edit({ action: 'delete', asset: a })}
          >
            {t('Delete')}
          </Button>
        </div>
      )}
      {admin && (
        <div>
          {expired && t('Expired')}
          {!expired && (ready ? t('Ready') : t('Pending upload'))}
          <p>
            {t('Created')} {date.format(a.created_at * 1000)}
          </p>
        </div>
      )}
    </article>
  )
}
export function MediaLibrary({ admin }: { admin: boolean }) {
  const { t } = useTranslation()
  const uid = useAuthStore((s) => s.auth.user?.id)
  const cache = useQueryClient()
  const [tab, setTab] = useState(() => {
    if (admin && window.location.hash === '#reconciliation') {
      return 'reconciliation'
    }
    if (!admin && window.location.hash === '#billing') return 'billing'
    return 'assets'
  })
  const [editor, edit] = useState<Editor>()
  const [filters, set] = useState<Filters>({
    page: 1,
    type: '',
    storage: '',
    q: '',
    user_id: '',
  })
  const [search, setSearch] = useState('')
  const [user, setUser] = useState('')
  const update = (v: Partial<Filters>) =>
    set((prev) => ({ ...prev, page: 1, ...v }))
  const query = useQuery({
    queryKey: ['media', uid, admin, filters],
    enabled: !!uid,
    queryFn: ({ signal }) => readLibrary(admin, filters, signal),
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
  })
  const data = query.data
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ['media', uid] })
  }
  const pages = Math.max(1, Math.ceil((data?.total || 0) / 20))
  const billing = !admin || Number(filters.user_id) > 0
  return (
    <SectionPageLayout stackActionsOnMobile>
      <SectionPageLayout.Title>
        {admin ? t('Media administration') : t('Media library')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button variant='outline' onClick={refresh} aria-label={t('Refresh')}>
          <RefreshCw />
        </Button>
        {!admin && (
          <>
            <Button variant='outline' onClick={() => edit({ action: 'buy' })}>
              <HardDrive />
              {t('Buy storage')}
            </Button>
            <Button onClick={() => edit({ action: 'upload' })}>
              <Upload />
              {t('Upload media')}
            </Button>
          </>
        )}
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='cxc-media cxc-media-stack'>
          {admin && (
            <form
              className='cxc-panel cxc-media-tools'
              onSubmit={(e) => {
                e.preventDefault()
                setTab((previous) =>
                  previous === 'reconciliation' ? previous : 'assets'
                )
                update({ user_id: user })
              }}
            >
              <Input
                value={user}
                type='number'
                min={1}
                placeholder={t('User ID')}
                aria-label={t('User ID')}
                onChange={(e) => setUser(e.target.value)}
              />
              <Button type='submit'>{t('View account')}</Button>
              <Button
                variant='outline'
                type='button'
                onClick={() => {
                  setUser('')
                  setTab((previous) =>
                    previous === 'reconciliation' ? previous : 'assets'
                  )
                  update({ user_id: '' })
                }}
              >
                {t('All users')}
              </Button>
              <p>
                {t(
                  'Select an account to see daily traffic and storage orders.'
                )}
              </p>
            </form>
          )}
          {query.isPending && <LoadingState />}
          {query.isError && <ErrorState onRetry={refresh} />}
          {data && (
            <>
              <Overview data={data} />
              {!admin && (
                <p>
                  {t(
                    'Temporary files are automatically cleaned up once the task returns its generation result (or after 24 hours if unused). Model reads, downloads and previews are billed by bytes sent.'
                  )}{' '}
                  <a href='/storage'>{t('View pricing')}</a> ·{' '}
                  <a href='/guide/assets'>{t('API documentation')}</a>
                </p>
              )}
              {(billing || admin) && (
                <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
                  <TabsList>
                    <TabsTrigger value='assets'>{t('Assets')}</TabsTrigger>
                    {billing && (
                      <TabsTrigger value='billing'>
                        {t('Usage and billing')}
                      </TabsTrigger>
                    )}
                    {admin && (
                      <TabsTrigger value='reconciliation'>
                        {t('Traffic reconciliation')}
                      </TabsTrigger>
                    )}
                  </TabsList>
                </Tabs>
              )}
              {admin && tab === 'reconciliation' && (
                <Reconciliation account={filters.user_id} today={data.today} />
              )}
              {tab === 'billing' && billing && (
                <Billing
                  key={filters.user_id}
                  data={data}
                  admin={admin}
                  edit={edit}
                  adminId={admin ? Number(filters.user_id) : undefined}
                />
              )}
              {(tab === 'assets' || (tab === 'billing' && !billing)) && (
                <section className='cxc-panel'>
                  <form
                    className='cxc-media-tools'
                    onSubmit={(e) => {
                      e.preventDefault()
                      update({ q: search })
                    }}
                  >
                    <CloudSelect
                      label={t('Storage')}
                      value={filters.storage}
                      options={[
                        { value: '', label: t('All storage') },
                        { value: 'temporary', label: t('Temporary storage') },
                        { value: 'paid', label: t('Long-term storage') },
                      ]}
                      onChange={(storage) => update({ storage })}
                    />
                    <CloudSelect
                      label={t('Media type')}
                      value={filters.type}
                      options={[
                        { value: '', label: t('All types') },
                        { value: 'image', label: t('Image') },
                        { value: 'video', label: t('Video') },
                        { value: 'audio', label: t('Audio') },
                      ]}
                      onChange={(type) => update({ type })}
                    />
                    <Input
                      placeholder={t('Filename or asset ID')}
                      aria-label={t('Filename or asset ID')}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <Button type='submit' variant='outline'>
                      {t('Search')}
                    </Button>
                  </form>
                  {data.items.length === 0 && (
                    <EmptyState
                      icon={FolderOpen}
                      title={t('No matching assets')}
                      description={
                        admin
                          ? t('Try another account or filter.')
                          : t('Upload an image, video or audio file to start.')
                      }
                    />
                  )}
                  {data.items.map((a) => (
                    <AssetRow
                      key={a.id}
                      asset={a}
                      now={data.now}
                      admin={admin}
                      edit={edit}
                      paid={!!data.grants?.some((g) => g.expires_at > data.now)}
                    />
                  ))}
                  {(pages > 1 || filters.page > 1) && (
                    <div className='cxc-media-buttons'>
                      <Button
                        variant='outline'
                        disabled={filters.page <= 1}
                        onClick={() => update({ page: filters.page - 1 })}
                      >
                        {t('Previous')}
                      </Button>
                      {filters.page} / {pages}
                      <Button
                        variant='outline'
                        disabled={filters.page >= pages}
                        onClick={() => update({ page: filters.page + 1 })}
                      >
                        {t('Next')}
                      </Button>
                    </div>
                  )}
                </section>
              )}
              {editor && !admin && (
                <MediaDialog
                  data={data}
                  editor={editor}
                  refresh={refresh}
                  close={() => edit(undefined)}
                />
              )}
            </>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
