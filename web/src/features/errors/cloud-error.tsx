import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { CXY_COMPACT_MARK, CXY_NAME, CXY_WORDMARK } from '@/lib/cxy-brand'
import { updatePageHead } from '@/lib/site-pages'
import { cn } from '@/lib/utils'

import '../../../public/cxy/failure.css'

type FailureProps = {
  status?: number
  minimal?: boolean
  className?: string
}

export function CloudError({ status, className, minimal }: FailureProps) {
  const { t } = useTranslation()
  const [title, description] = (
    {
      401: [
        t('Please sign in'),
        t('Sign in again to continue to your account.'),
      ],
      403: [
        t('Access restricted'),
        t(
          'Your account does not have access to this page. You can return to the console and choose another service.'
        ),
      ],
      404: [
        t('Page not found'),
        t('Check the address or choose a service from the home page.'),
      ],
      429: [
        t('Too many requests'),
        t('Please wait a moment before trying again.'),
      ],
      503: [
        t('Service maintenance'),
        t('This service is being updated. Please try again in a few minutes.'),
      ],
    } as Record<number, string[]>
  )[status ?? 0] ?? [
    t('Page temporarily unavailable'),
    t(
      'Try reloading this page. If the problem continues, please try again later.'
    ),
  ]
  useEffect(() => {
    if (minimal) return
    updatePageHead(
      { title: `${title} | ${CXY_NAME}`, description },
      CXY_NAME,
      '',
      window.location.pathname,
      false
    )
  }, [title, description, minimal])
  const retry = !status || status >= 500 || status === 429
  return (
    <div
      className={cn('cx-failure', minimal && 'cx-failure-compact', className)}
    >
      {!minimal && (
        <div className='cx-failure-bar'>
          <a href='/' className='cx-brand'>
            <img height='46' width='146' src={CXY_WORDMARK} alt={CXY_NAME} />
          </a>
          <a href='/guide'>{t('API documentation')}</a>
        </div>
      )}
      <div className='cx-failure-main' role='alert'>
        <div className='cx-failure-art' aria-hidden='true'>
          <i />
          <i />
          <span>
            <img src={CXY_COMPACT_MARK} width='64' height='40' alt='' />
          </span>
        </div>
        <div className='cx-failure-copy'>
          {status !== undefined && (
            <strong role='heading' aria-level={2}>
              {status}
            </strong>
          )}
          <h1>{title}</h1>
          <p>{description}</p>
          {!minimal && (
            <div className='cx-failure-links'>
              {retry && (
                <button type='button' onClick={() => window.location.reload()}>
                  {t('Reload page')}
                </button>
              )}
              {status === 401 && <a href='/sign-in'>{t('Sign in')}</a>}
              {status === 403 && (
                <a href='/dashboard/overview'>{t('Console')}</a>
              )}
              <a href='/'>{t('Back to Home')}</a>
              {status === 404 && <a href='/market'>{t('Browse models')}</a>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
