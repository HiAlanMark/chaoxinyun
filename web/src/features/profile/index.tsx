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
import { SlidersHorizontal, PanelLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout/components/section-page-layout'

import '@/features/cxy-console/preferences.css'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/components/ui/dialog'
import { AccountOverview } from '@/features/cxy-console/account'
import { useStatus } from '@/hooks/use-status'
import { useAuthStore } from '@/stores/auth-store'

import { CheckinCalendarCard } from './components/checkin-calendar-card'
import { ProfileHeader } from './components/profile-header'
import { ProfileSettingsCard } from './components/profile-settings-card'
import { SidebarModulesCard } from './components/sidebar-modules-card'
import { useProfile } from './hooks'

export function AccountManagement() {
  const { t } = useTranslation()
  const { profile, loading, updating, updateProfile, fetchProfile } =
    useProfile()
  const { status } = useStatus()

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        {t('Account management')}
      </SectionPageLayout.Title>
      <SectionPageLayout.Content>
        {loading && <ProfileHeader profile={null} loading />}
        {!loading && profile && (
          <AccountOverview
            profile={profile}
            updating={updating}
            save={updateProfile}
          />
        )}
        {profile && status?.checkin_enabled === true && (
          <div className='mt-4'>
            <CheckinCalendarCard
              checkinEnabled
              turnstileEnabled={
                !!(status.turnstile_check && status.turnstile_site_key)
              }
              turnstileSiteKey={status.turnstile_site_key || ''}
            />
          </div>
        )}
        {!loading && !profile && (
          <button
            type='button'
            className='cxc-outline'
            onClick={() => void fetchProfile()}
          >
            {t('Retry')}
          </button>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}

export function Profile() {
  const { t } = useTranslation()
  const { profile, loading, refreshProfile } = useProfile()
  const { status } = useStatus()
  const permissions = useAuthStore((s) => s.auth.user?.permissions)

  const canConfigureSidebar = permissions?.sidebar_settings !== false
  // Older cached status payloads lack these fields; the site default is on.
  const quotaRemindEnabled = status?.quota_remind_enabled !== false
  const quotaRemindThreshold = status?.quota_remind_threshold ?? 0

  return (
    <main className='cxc-scroll cxc-preferences' id='main'>
      <div className='cxc-pref-width'>
        <div className='cxc-pref-title'>
          <div>
            <h1 className='cxc-title'>{t('Notification preferences')}</h1>
            <p>
              {t(
                'Choose where to receive updates and when we should notify you.'
              )}
            </p>
          </div>
          {canConfigureSidebar && (
            <Dialog>
              <DialogTrigger className='cxc-outline'>
                <PanelLeft size={16} />
                {t('Customize navigation')}
              </DialogTrigger>
              <DialogContent className='cxc-pop cxc-sidebar-settings'>
                <DialogHeader>
                  <DialogTitle>{t('Customize navigation')}</DialogTitle>
                  <DialogDescription>
                    {t('Changes affect the shortcuts shown in your sidebar.')}
                  </DialogDescription>
                </DialogHeader>
                <SidebarModulesCard />
              </DialogContent>
            </Dialog>
          )}
        </div>
        {!profile && !loading ? (
          <section className='cxc-panel'>
            <SlidersHorizontal size={22} />
            <p>{t('Could not load preferences.')}</p>
            <button
              type='button'
              className='cxc-outline'
              onClick={refreshProfile}
            >
              {t('Retry')}
            </button>
          </section>
        ) : (
          <ProfileSettingsCard
            profile={profile}
            loading={loading}
            onProfileUpdate={refreshProfile}
            quotaRemindEnabled={quotaRemindEnabled}
            quotaRemindThreshold={quotaRemindThreshold}
          />
        )}
      </div>
    </main>
  )
}
