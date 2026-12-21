import {
  ChevronDown,
  ChevronRight,
  UserRound,
  ShieldCheck,
  Wallet,
  KeyRound,
  LogOut,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { NotificationPopover } from '@/components/notification-popover'

import './console.css'
import './header-panels.css'
import { SignOutDialog } from '@/components/sign-out-dialog'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { useNotifications } from '@/hooks/use-notifications'
import { useUserDisplay } from '@/hooks/use-user-display'
import { useAuthStore } from '@/stores/auth-store'

import { useConsoleNav } from './navigation'

function ProfileMenu({ can }: { can: (path: string) => boolean }) {
  const { t } = useTranslation()
  const user = useAuthStore((s) => s.auth.user)
  const { displayName, roleLabel, initials } = useUserDisplay(user)
  const [signOut, setSignOut] = useState(false)
  const avatar = (
    <span aria-hidden='true' className='cxc-profile-mark'>
      {initials || <UserRound size={18} strokeWidth={1.85} />}
    </span>
  )
  const actions = [
    { path: '/profile', name: t('Account management'), icon: UserRound },
    { path: '/security', name: t('Account protection'), icon: ShieldCheck },
    { path: '/wallet', name: t('Financial center'), icon: Wallet },
    { path: '/keys', name: t('Developer API keys'), icon: KeyRound },
  ].filter((item) => can(item.path))
  const group =
    user?.group && user.group !== 'default' ? user.group : t('Default group')
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={
            <Button
              variant='ghost'
              className='cxc-user-trigger cxc-personal'
              aria-label={t('Account menu')}
            />
          }
        >
          {avatar}
          <span className='cxc-user-name cxc-truncate'>{displayName}</span>
          <ChevronDown size={14} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          className='cxc-pop cxc-account-pop'
          align='end'
          sideOffset={10}
        >
          <div className='cxc-identity-banner'>
            <div>
              {avatar}
              <div>
                <strong className='cxc-truncate'>{displayName}</strong>
                <span>
                  {t('Account ID')} · {user?.id}
                </span>
              </div>
            </div>
            <div className='cxc-account-chips'>
              <span className='cxc-truncate'>{roleLabel}</span>
              <span className='cxc-truncate' title={group}>
                {group}
              </span>
            </div>
          </div>
          {actions.map(({ path, name, icon: Icon }) => (
            <DropdownMenuItem
              key={path}
              className='cxc-account-destination'
              render={<a href={path} />}
            >
              <Icon />
              <span>{name}</span>
              <ChevronRight />
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className='cxc-exit'
            onClick={() => setSignOut(true)}
          >
            <LogOut size={16} />
            {t('Sign out')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SignOutDialog open={signOut} onOpenChange={setSignOut} />
    </>
  )
}

/** The very same signed-in controls are mounted on public and console pages. */
export default function SignedTools() {
  const notices = useNotifications()
  const { t } = useTranslation()
  const nav = useConsoleNav()
  return (
    <div
      className='cxc-top-actions'
      role='group'
      aria-label={t('Account options')}
    >
      <ThemeSwitch />
      <NotificationPopover
        open={notices.popoverOpen}
        onOpenChange={notices.setPopoverOpen}
        unreadCount={notices.unreadCount}
        unreadAnnouncements={notices.unreadAnnouncementsCount}
        unreadNotice={notices.unreadNoticeCount}
        activeTab={notices.activeTab}
        onTabChange={notices.setActiveTab}
        notice={notices.notice}
        announcements={notices.announcements}
        loading={notices.loading}
      />
      <span className='cxc-tool-divider' aria-hidden='true' />
      <ProfileMenu can={nav.can} />
    </div>
  )
}
