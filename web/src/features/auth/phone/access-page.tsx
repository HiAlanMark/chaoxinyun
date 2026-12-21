import { ArrowRight } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useTheme } from '@/context/theme-provider'
import { CompanyFiling, Navigation } from '@/features/chaoxinyun/navigation'
import { useStatus } from '@/hooks/use-status'
import { useSystemConfig } from '@/hooks/use-system-config'
import { siteName } from '@/lib/cxy-brand'
import { getModuleAccessFromStatus } from '@/lib/nav-modules'

import { saveAffiliateCode } from '../lib/storage'
import { PhoneForm } from './phone-form'

import './access.css'

export function AccessPage({
  registering = false,
  redirectTo,
  children,
}: {
  registering?: boolean
  redirectTo?: string
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const { resolvedTheme } = useTheme()
  const { status } = useStatus()
  const { systemName, logo, loading } = useSystemConfig()
  const brand = status?.system_name || siteName(systemName, logo, loading)
  const registrationAllowed =
    !status?.self_use_mode_enabled &&
    status?.register_enabled !== false &&
    status?.password_register_enabled !== false
  const accountTitle = registering
    ? t('Create your {{name}} account', { name: brand })
    : t('Sign in to {{name}}', { name: brand })
  const title = children ? t('Security verification') : accountTitle
  const paused = registering && !registrationAllowed
  useEffect(() => {
    const aff = new URLSearchParams(window.location.search).get('aff')?.trim()
    if (aff) saveAffiliateCode(aff)
  }, [])
  return (
    <div className='cx-access-page'>
      <div className='cx-root cx-access-navbar'>
        <Navigation
          page='other'
          pricing={getModuleAccessFromStatus(status, 'pricing').enabled}
        />
      </div>
      <div className='cx-access'>
        <aside className='cx-access-art' aria-label={t('Model services')}>
          <img
            alt=''
            className='cx-access-glass'
            src={
              resolvedTheme === 'dark'
                ? '/cxy/brand-access-night.webp'
                : '/cxy/brand-access.webp'
            }
            fetchPriority='high'
            width='1122'
            height='1402'
          />
          <div className='cx-access-slogan'>
            <p>{t('One API, many models').replace('，', '，\n')}</p>
            <span>{t('Chat, code, images and video in one place.')}</span>
          </div>
        </aside>
        <main className='cx-access-work'>
          <div className='cx-access-body'>
            <h1>{title}</h1>
            {children}
            {paused && (
              <p className='cx-access-paused'>
                {t('Registration is currently disabled.')}
              </p>
            )}
            {!paused && !children && (
              <PhoneForm registering={registering} redirectTo={redirectTo} />
            )}
            <div className='cx-access-links'>
              {registering && (
                <span>
                  {t('Already have an account?')}{' '}
                  <a href='/sign-in'>
                    {t('Sign in now')}
                    <ArrowRight size={15} />
                  </a>
                </span>
              )}
              {!children && !registering && registrationAllowed && (
                <span>
                  {t("Don't have an account?")}{' '}
                  <a href='/sign-up'>
                    {t('Sign up now')}
                    <ArrowRight size={15} />
                  </a>
                </span>
              )}
            </div>
          </div>
          <footer>
            <CompanyFiling status={status} compact />
          </footer>
        </main>
      </div>
    </div>
  )
}
