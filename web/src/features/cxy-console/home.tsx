import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronRight,
  Eye,
  EyeOff,
  ExternalLink,
  UsersRound,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { Button } from '@/components/ui/button'
import { AnnouncementDetailModal } from '@/features/dashboard/components/overview/announcement-detail-dialog'
import { useAnnouncements } from '@/features/dashboard/hooks/use-status-data'
import { getPreviewText } from '@/features/dashboard/lib'
import type { AnnouncementItem } from '@/features/dashboard/types'
import { getApiKeys } from '@/features/keys/api'
import { useProfile } from '@/features/profile/hooks/use-profile'
import { useUserDisplay } from '@/hooks/use-user-display'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber, formatQuota } from '@/lib/format'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { EmptyBox, ProductMark } from './art'
import {
  catalog,
  destination,
  guide,
  historyKey,
  historyPath,
  recentPaths,
  reminders,
  useConsoleNav,
} from './navigation'
import { useAvailableModels } from './use-available-models'

import './home.css'

function Notices() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const { items, loading } = useAnnouncements()
  const [selected, setSelected] = useState<AnnouncementItem | null>(null)
  return (
    <section className='cxc-panel cxc-notices'>
      <h2 className='cxc-title'>{t('Announcements')}</h2>
      {loading && <div className='cxc-loading' />}
      {!loading &&
        items.length > 0 &&
        items.slice(0, 6).map((a, i) => (
          <button key={a.id ?? i} type='button' onClick={() => setSelected(a)}>
            <span className='cxc-truncate'>{getPreviewText(a.content)}</span>
            {a.publishDate && (
              <small>
                {new Date(a.publishDate).toLocaleDateString(locale)}
              </small>
            )}
          </button>
        ))}
      {!loading && !items.length && (
        <EmptyBox label={t('No announcements at this time')} />
      )}
      <AnnouncementDetailModal
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
        announcement={selected}
      />
    </section>
  )
}

export function ConsoleHome() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const nav = useConsoleNav()
  const user = useAuthStore((s) => s.auth.user)
  const { profile } = useProfile()
  const { displayName, roleLabel, initials } = useUserDisplay(user)
  const [hidden, setHidden] = useState(true)
  const money = (value?: number) => {
    if (hidden) return '******'
    return value === undefined ? '—' : formatQuota(value)
  }
  const [topic, setTopic] = useState(0)
  const models = useAvailableModels(nav.can(catalog))
  const keys = useQuery({
    queryKey: ['console', 'key-count', user?.id],
    enabled: !!user && nav.can('/keys'),
    queryFn: async () =>
      requireServerSuccess(await getApiKeys({ p: 1, size: 1 })).data?.total,
  })
  const featured = models.data?.[0]
  const products = [
    [catalog, t('Model library'), t('Explore models')],
    ['/playground', t('Playground'), t('Try a conversation')],
    ['/keys', t('API Keys'), t('Manage access')],
    ['/usage-logs/common', t('Request logs'), t('Review requests')],
  ]
    .map(([path, name, desc], kind) => ({ path, name, desc, kind }))
    .filter((i) => nav.can(i.path))
  const metrics = [
    [catalog, t('Available models'), models.data?.length ?? '—'],
    ['/keys', t('API Keys'), keys.data ?? '—'],
    [
      '/dashboard/models',
      t('Total requests'),
      profile ? formatNumber(profile.request_count, locale) : '—',
    ],
    [
      '/usage-logs/common',
      t('Total spend'),
      profile ? formatQuota(profile.used_quota) : '—',
    ],
  ].filter(([path]) => nav.can(String(path)))
  let recent: string[] = []
  try {
    if (user) {
      recent = recentPaths(
        localStorage.getItem(historyKey(user.id)),
        nav.all.map((i) => i.path)
      )
    }
  } catch {
    /* Private browsing */
  }
  const docs = [
    {
      name: t('Getting started'),
      links: [
        [guide, t('Connect your first model')],
        ['/guide', t('API documentation')],
        ['/keys', t('Create an API key')],
      ],
    },
    {
      name: t('Model services'),
      links: [
        [catalog, t('Browse available models')],
        ['/playground', t('Test a model online')],
        ['/pricing', t('View model pricing')],
      ],
    },
    {
      name: t('Account and billing'),
      links: [
        ['/security', t('Account security')],
        ['/wallet', t('Balance and top-ups')],
        [reminders, t('Balance alerts')],
      ],
    },
  ]
    .map((g) => ({
      ...g,
      links: g.links.filter(
        ([path]) =>
          nav.can(path) ||
          path === '/guide' ||
          path === '/market' ||
          path === '/pricing'
      ),
    }))
    .filter((g) => g.links.length)
  const fees = [
    [historyPath, t('Top-up history')],
    ['/usage-logs/common', t('Request logs')],
    [reminders, t('Balance alerts')],
  ].filter(([path]) => nav.can(path))
  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Account overview')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className='cxc-desk'>
          <div className='cxc-home-column'>
            <section className='cxc-panel cxc-shortcuts'>
              {recent.length > 0 && (
                <div className='cxc-recent'>
                  <h2>{t('Recently visited')}</h2>
                  <div>
                    {recent.slice(0, 4).map((path) => (
                      <Link
                        key={path}
                        {...destination(path)}
                        className='cxc-outline'
                      >
                        <span className='cxc-truncate'>
                          {nav.all.find((i) => i.path === path)?.label ??
                            products.find((p) => p.path === path)?.name}
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
              <h2>{t('Quick access')}</h2>
              <div className='cxc-products'>
                {products.map(({ path, name, desc, kind }) => (
                  <Link key={path} to={path}>
                    <ProductMark kind={kind} />
                    <span>
                      <strong>{name}</strong>
                      <small>{desc}</small>
                    </span>
                  </Link>
                ))}
                {!products.length && (
                  <Link to='/guide'>
                    <ProductMark kind={0} />
                    {t('API documentation')}
                  </Link>
                )}
              </div>
            </section>
            {metrics.length > 0 && (
              <section className='cxc-panel cxc-services'>
                <div className='cxc-line'>
                  <h2 className='cxc-title'>{t('My services')}</h2>
                  {nav.can('/dashboard/models') && (
                    <Link
                      className='cxc-link'
                      to='/dashboard/$section'
                      params={{ section: 'models' }}
                    >
                      {t('Token usage')}
                      <ChevronRight size={14} />
                    </Link>
                  )}
                </div>
                <div className='cxc-home-metrics'>
                  {metrics.map(([path, name, value]) => (
                    <Link key={path} to={String(path)}>
                      <span>{name}</span>
                      <strong>{value}</strong>
                    </Link>
                  ))}
                </div>
              </section>
            )}
            <section className='cxc-panel cxc-recommended'>
              <h2 className='cxc-title'>
                {featured ? t('Recommended for you') : t('Integration guide')}
              </h2>
              <div className='cxc-home-banner'>
                <div>
                  <h3>{featured || t('Connect your first model')}</h3>
                  <p>
                    {featured
                      ? t('Available in your billing group')
                      : t(
                          'Find your endpoint, create a key and run an example request.'
                        )}
                  </p>
                  <Link
                    className='cxc-primary'
                    {...(featured
                      ? { to: catalog, search: { q: featured } }
                      : {
                          to: '/guide/$topic',
                          params: { topic: 'quickstart' },
                        })}
                  >
                    {featured ? t('View model') : t('View guide')}
                    <ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            </section>
            <section className='cxc-panel cxc-help'>
              <h2 className='cxc-title'>{t('Help center')}</h2>
              <div>
                {docs.map((doc, i) => (
                  <button
                    type='button'
                    key={doc.name}
                    aria-pressed={i === topic}
                    onClick={() => setTopic(i)}
                  >
                    {doc.name}
                  </button>
                ))}
              </div>
              {(docs[topic] ?? docs[0]).links.map(([path, label]) => (
                <Link key={path} {...destination(path)}>
                  {label}
                  <ExternalLink size={14} />
                </Link>
              ))}
            </section>
          </div>
          <div className='cxc-home-column cxc-home-secondary'>
            <section className='cxc-panel cxc-who'>
              <div className='cxc-line'>
                <span className='cxc-avatar'>
                  {initials || <UsersRound size={23} />}
                </span>
                <h2 className='cxc-truncate'>{displayName}</h2>
                {nav.can('/profile') && (
                  <Link to='/profile' className='cxc-link'>
                    {t('Manage account')}
                    <ChevronRight size={14} />
                  </Link>
                )}
              </div>
              <div className='cxc-who-id'>
                {t('Account ID')} <bdi>{user?.id}</bdi>
                <span>{roleLabel}</span>
              </div>
              <div className='cxc-group-card'>
                <small>{t('Billing group')}</small>
                <strong className='cxc-truncate'>
                  {(profile?.group || user?.group) === 'default'
                    ? t('Default group')
                    : profile?.group || user?.group || t('Default group')}
                </strong>
                <svg viewBox='0 0 120 72' fill='none' aria-hidden='true'>
                  <path d='m0 72 81-52 51 26v26' fill='#d7e7ff' />
                  <path d='m31 51 39-23 41 23-41 22Z' fill='#aacfff' />
                  <path d='m31 46 39-23 41 23-41 22Z' fill='#eff7ff' />
                  <path d='m45 29 26-15 25 15v16L71 60 45 45Z' fill='#8ebaff' />
                  <path d='M71 60V44l25-15v16Z' fill='#6e9fff' />
                  <path d='m45 29 26-15 25 15-25 15Z' fill='#f4faff' />
                  <path d='m55 29 16-9 15 9-15 9Z' fill='#c0dbff' />
                </svg>
              </div>
            </section>
            {nav.can('/wallet') && (
              <section className='cxc-panel cxc-money'>
                <h2 className='cxc-title'>{t('Billing information')}</h2>
                <div className='cxc-cost-links'>
                  {fees.map(([path, label]) => (
                    <Link key={path} {...destination(path)}>
                      {label}
                    </Link>
                  ))}
                </div>
                <div className='cxc-home-balance'>
                  {t('Available balance')}
                  <Button
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    onClick={() => setHidden(!hidden)}
                    aria-label={hidden ? t('Show balance') : t('Hide balance')}
                  >
                    {hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                </div>
                <div className='cxc-line'>
                  <strong>{money(profile?.quota)}</strong>
                  <Link to='/wallet' className='cxc-primary'>
                    {t('Top up')}
                  </Link>
                </div>
                <div className='cxc-spend'>
                  {t('Total spend')}
                  <span>{money(profile?.used_quota)}</span>
                </div>
              </section>
            )}
            <Notices />
          </div>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
