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
import { ShieldCheck } from 'lucide-react'

import '@/features/cxy-console/account.css'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { useProfile } from '@/features/profile/hooks/use-profile'

import { AccountActionCard } from './components/account-action-card'
import { LoginSessionsCard } from './components/login-sessions-card'
import { PhoneBinding } from './components/phone-binding'
import { TwoFACard } from './components/two-fa-card'

export function Security() {
  const { t } = useTranslation()
  const { profile, loading, refreshProfile, fetchProfile } = useProfile()

  let content: ReactNode
  if (loading) {
    content = (
      <div role='status' aria-label={t('Loading...')} className='space-y-4'>
        <Skeleton className='h-28 w-full' />
        <Skeleton className='h-52 w-full' />
        <Skeleton className='h-52 w-full' />
      </div>
    )
  } else if (!profile) {
    content = (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{t('Failed to load profile')}</EmptyTitle>
          <EmptyDescription>
            {t('Refresh the list and try again.')}
          </EmptyDescription>
        </EmptyHeader>
        <Button
          type='button'
          variant='outline'
          onClick={() => void fetchProfile()}
        >
          {t('Retry')}
        </Button>
      </Empty>
    )
  } else {
    content = (
      <div className='cxc-protection'>
        <section
          className='cxc-panel cxc-signin-settings'
          aria-labelledby='security-authentication'
        >
          <header>
            <span>
              <ShieldCheck size={23} />
            </span>
            <div>
              <h3 id='security-authentication'>
                {t('Login & Authentication')}
              </h3>
              <p>
                {t('Sign in with a mobile number and password or an SMS code.')}
              </p>
            </div>
          </header>
          <ul aria-label={t('Account Bindings')}>
            <PhoneBinding disabled={false} />
          </ul>
          <AccountActionCard
            action='password'
            username={profile.username}
            hasPassword={profile.has_password}
            onUpdate={refreshProfile}
          />
        </section>
        <aside aria-label={t('Security verification')} className='cxc-factor'>
          <TwoFACard loading={loading} />
        </aside>
        <section
          aria-label={t('Sessions & Access')}
          className='cxc-trusted-devices'
        >
          <LoginSessionsCard />
        </section>
      </div>
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        {t('Account protection')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Content>{content}</SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
