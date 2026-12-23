import { Link, useRouter } from '@tanstack/react-router'
import { Menu, X, ArrowUpRight } from 'lucide-react'
import {
  type ReactNode,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

import { CxyWordmark } from '@/components/cxy-wordmark'
import { ThemeSwitch } from '@/components/theme-switch'
import type { SystemStatus } from '@/features/auth/types'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { CXY_MARK, hasWordmark, siteName } from '@/lib/cxy-brand'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'
import { useAuthStore } from '@/stores/auth-store'

const SignedTools = lazy(() => import('../cxy-console/signed-tools'))

export type Page =
  | 'home'
  | 'market'
  | 'guide'
  | 'pricing'
  | 'about'
  | 'servers'
  | 'cdn'
  | 'storage'
type SiteLinkProps = {
  href: string
  children: ReactNode
  className?: string
  'aria-current'?: 'page'
}
// Real links remain available to keyboard navigation, new tabs and crawlers.
// Router context is optional in the static/error-page header.
function SiteLink({ href, ...props }: SiteLinkProps) {
  const router = useRouter({ warn: false })
  if (!router) return <a href={href} {...props} />
  return (
    <Link
      to={href}
      preload='intent'
      activeOptions={{ exact: true, includeSearch: false }}
      activeProps={{ className: '' }}
      {...props}
    />
  )
}
export function Brand() {
  const { logo, systemName, loading } = useSystemConfig()
  const name = siteName(systemName, logo, loading)
  return (
    <SiteLink className='cx-brand' href='/'>
      {hasWordmark(name, logo) ? (
        <CxyWordmark />
      ) : (
        <>
          <img alt='' width='42' height='42' src={logo || CXY_MARK} />
          {name}
        </>
      )}
    </SiteLink>
  )
}
export function MainLinks({
  page,
  pricing,
  compact = false,
}: {
  page: Page | 'other' | 'console'
  pricing: boolean
  compact?: boolean
}) {
  const { t } = useTranslation()
  const links = [
    ['home', t('Home')],
    ['market', t('Model library')],
    ...(pricing ? [['pricing', t('Model pricing')]] : []),
    ['servers', t('Servers')],
    ['cdn', 'CDN'],
    ['storage', t('Media library')],
    ['guide', t('API documentation')],
    ['about', t('About')],
  ]
  return (
    <>
      {links.map(([path, name]) => (
        <SiteLink
          key={path}
          className={compact ? undefined : 'cx-nav-link'}
          aria-current={page === path ? 'page' : undefined}
          href={path === 'home' ? '/' : `/${path}`}
        >
          {name}
          {compact && <ArrowUpRight size={14} />}
        </SiteLink>
      ))}
    </>
  )
}

export function Navigation({
  page,
  pricing,
  drawer,
}: {
  drawer?: { open: boolean; toggle: () => void }
  page: Page | 'other' | 'console'
  pricing: boolean
}) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.auth.user)
  const { status } = useStatus()
  const [mobile, setMobile] = useState(false)
  const container = useRef<HTMLElement>(null)
  const register =
    status?.register_enabled !== false &&
    status?.password_register_enabled !== false &&
    !status?.self_use_mode_enabled
  useEffect(() => {
    function close(e: Event) {
      if (!container.current?.contains(e.target as Node)) {
        setMobile(false)
      }
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setMobile(false)
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  return (
    <header className='cx-head' ref={container}>
      <div className='cx-head-inner' data-signed-in={!!user}>
        <Brand />
        <nav
          className={mobile ? 'cx-nav cx-expanded' : 'cx-nav'}
          aria-label={t('Main navigation')}
        >
          <MainLinks page={page} pricing={pricing} />
          {!user && (
            <SiteLink
              className='cx-nav-link cx-small-only'
              href='/dashboard/overview'
            >
              {t('Console')}
            </SiteLink>
          )}
        </nav>
        <div className='cx-actions'>
          {!user && (
            <SiteLink
              className='cx-nav-link cx-large-only'
              href='/dashboard/overview'
            >
              {t('Console')}
            </SiteLink>
          )}
          {user ? (
            <Suspense fallback={<ThemeSwitch />}>
              <SignedTools />
            </Suspense>
          ) : (
            <ThemeSwitch />
          )}
          {!user && register && (
            <SiteLink className='cx-nav-link cx-login' href='/sign-in'>
              {t('Sign in')}
            </SiteLink>
          )}
          {user && (
            <SiteLink className='cx-register' href='/dashboard/overview'>
              {t('Console')}
            </SiteLink>
          )}
          {!user && (
            <SiteLink
              href={register ? '/sign-up' : '/sign-in'}
              className='cx-register'
            >
              {register ? t('Register now') : t('Sign in')}
            </SiteLink>
          )}
          <button
            className='cx-small-only cx-menu-toggle'
            type='button'
            aria-label={t('Toggle navigation')}
            aria-expanded={drawer?.open ?? mobile}
            onClick={() => {
              if (drawer) {
                drawer.toggle()
                return
              }
              setMobile(!mobile)
            }}
          >
            {mobile ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  )
}

export function OpenSourceNotice() {
  const { t } = useTranslation()
  return (
    <div className='cx-source-info'>
      <span>
        Frontend design and development by{' '}
        <a
          href='https://github.com/QuantumNous/new-api'
          target='_blank'
          rel='noopener noreferrer'
        >
          New API
        </a>{' '}
        contributors. ·{' '}
        <a href='/cxy/source.zip' download>
          {t('Source code')}
        </a>{' '}
        · <a href='/cxy/license.txt'>AGPL-3.0</a>
      </span>
    </div>
  )
}

export function CompanyFiling({
  status,
  compact = false,
}: {
  status: Pick<
    SystemStatus,
    'user_agreement_enabled' | 'privacy_policy_enabled'
  > | null
  compact?: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      <span>2022-2027 浙江超信云计算有限公司 版权所有</span>
      <a
        href='https://beian.miit.gov.cn/'
        target='_blank'
        rel='noopener noreferrer'
      >
        浙ICP备2022008730号
      </a>
      <a
        href='https://beian.mps.gov.cn/#/query/webSearch?code=33040202001131'
        target='_blank'
        rel='noopener noreferrer'
      >
        浙公网安备33040202001131号
      </a>
      <span>
        {compact ? 'B1-20233024' : '增值电信业务经营许可证 B1-20233024'}
      </span>
      {status?.user_agreement_enabled && (
        <a href='/user-agreement'>{t('User Agreement')}</a>
      )}
      {status?.privacy_policy_enabled && (
        <a href='/privacy-policy'>{t('Privacy Policy')}</a>
      )}
    </>
  )
}

export function SiteFooter() {
  const { t } = useTranslation()
  const { status } = useStatus()
  const columns = [
    {
      label: t('Products'),
      links: [
        [t('Model library'), '/market'],
        [t('Server rental and colocation'), '/servers'],
        [t('CDN acceleration'), '/cdn'],
        [t('Media library'), '/storage'],
        ...(getModuleAccessFromStatus(status, 'pricing').enabled
          ? [[t('Model pricing'), '/pricing']]
          : []),
      ],
    },
    {
      label: t('Developers'),
      links: [
        [t('Documentation'), '/guide'],
        [t('Quick start'), '/guide/quickstart'],
        [t('API reference'), '/guide/api'],
        [t('SDK examples'), '/guide/sdks'],
      ],
    },
    {
      label: t('Console'),
      links: [
        [t('Playground'), '/playground'],
        [t('API Keys'), '/keys'],
        [t('Usage details'), '/usage-logs/common'],
        [t('Balance and top-ups'), '/wallet'],
      ],
    },
    {
      label: t('Help and support'),
      links: [
        [t('About Chaoxinyun'), '/about'],
        [t('FAQ'), '/guide/faq'],
        [t('Error codes'), '/guide/errors'],
        [t('Account security'), '/guide/security'],
      ],
    },
  ]
  return (
    <footer className='cx-footer'>
      <div className='cx-container'>
        <div className='cx-foot-grid'>
          <div className='cx-foot-brand'>
            <Brand />
            <p>
              {t(
                'Zhejiang Chaoxinyun Computing Co., Ltd. provides edge computing, cloud security, data center and AI services.'
              )}
            </p>
          </div>
          {columns.map((col) => (
            <nav key={col.label} aria-label={col.label}>
              <h3>{col.label}</h3>
              {col.links.map(([label, url]) => (
                <SiteLink key={url} href={url}>
                  {label}
                </SiteLink>
              ))}
            </nav>
          ))}
        </div>
        <nav className='cx-foot-partners' aria-label={t('Partner links')}>
          <h3>{t('Partner links')}</h3>
          {[
            ['IDC公司', 'https://www.ip138.com/idc/'],
            ['GFW MaaS', 'https://gfw.net'],
            ['一言声色', 'https://yyss.cn'],
            ['短剧Lab', 'https://www.duanjulab.com'],
          ].map(([name, href]) => (
            <a key={href} href={href} target='_blank' rel='noopener noreferrer'>
              {name}
            </a>
          ))}
        </nav>
        <div className='cx-company'>
          <CompanyFiling status={status} />
        </div>
      </div>
    </footer>
  )
}
