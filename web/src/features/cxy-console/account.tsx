import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  CircleUserRound,
  PencilLine,
  ShieldCheck,
  UsersRound,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { UserProfile } from '@/features/profile/types'
import { AccountActionCard } from '@/features/security/components/account-action-card'
import { getRoleLabel, ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { useConsoleNav } from './navigation'

import './account.css'

export function AccountOverview({
  profile,
  save,
  updating,
}: {
  profile: UserProfile
  save: (data: { display_name: string }) => Promise<boolean>
  updating: boolean
}) {
  const { t } = useTranslation()
  const nav = useConsoleNav()
  const [editing, setEditing] = useState(false)
  const name = profile.display_name || profile.username
  const [draft, setDraft] = useState(name)
  const validName = draft.trim()
  const updatedName =
    validName.length > 0 && validName !== name && [...validName].length <= 20
  const group =
    profile.group && profile.group !== 'default'
      ? profile.group
      : t('Default group')
  async function submit() {
    if (!updatedName || updating) return
    const nextName = validName
    if (!(await save({ display_name: nextName }))) return
    const auth = useAuthStore.getState().auth
    if (auth.user?.id === profile.id) {
      auth.setUser({ ...auth.user, display_name: nextName })
    }
    setEditing(false)
  }
  return (
    <div className='cxc-account'>
      <section className='cxc-panel cxc-identity'>
        <header>
          <span className='cxc-identity-avatar' aria-hidden='true'>
            {[...name.trim()][0]?.toUpperCase() || <CircleUserRound />}
          </span>
          <div>
            <h2>{name}</h2>
            <span>{getRoleLabel(profile.role)}</span>
          </div>
          {!editing && (
            <Button
              variant='outline'
              size='sm'
              onClick={() => {
                setDraft(name)
                setEditing(true)
              }}
            >
              <PencilLine />
              {t('Edit display name')}
            </Button>
          )}
        </header>
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !updating) setEditing(false)
            }}
          >
            <label htmlFor='account-display-name'>{t('Display name')}</label>
            <div>
              <Input
                autoFocus
                id='account-display-name'
                value={draft}
                disabled={updating}
                autoComplete='nickname'
                onChange={(e) => setDraft(e.target.value)}
                aria-describedby='account-display-limit'
                aria-invalid={[...validName].length > 20}
              />
              <Button disabled={!updatedName || updating} type='submit'>
                {updating ? t('Saving...') : t('Save')}
              </Button>
              <Button
                variant='outline'
                disabled={updating}
                type='button'
                onClick={() => setEditing(false)}
              >
                {t('Cancel')}
              </Button>
            </div>
            <small id='account-display-limit'>
              {t('Use 1 to 20 characters. Your mobile sign-in stays the same.')}
            </small>
          </form>
        )}
        <dl>
          <div>
            <dt>{t('Account ID')}</dt>
            <dd>
              {profile.id}
              <CopyButton
                value={String(profile.id)}
                size='sm'
                aria-label={t('Copy ID')}
              />
            </dd>
          </div>
          <div>
            <dt>{t('Username')}</dt>
            <dd>{profile.username}</dd>
          </div>
          <div>
            <dt>{t('Billing group')}</dt>
            <dd>{group}</dd>
          </div>
        </dl>
      </section>
      <div className='cxc-identity-links'>
        {nav.can('/security') && (
          <Link to='/security' className='cxc-panel'>
            <ShieldCheck />
            <div>
              <h3>{t('Account protection')}</h3>
              <p>
                {t(
                  'Manage your phone, password, two-step verification and active sessions.'
                )}
              </p>
            </div>
            <ArrowRight />
          </Link>
        )}
        {nav.can('/teams') && (
          <Link to='/teams' className='cxc-panel'>
            <UsersRound />
            <div>
              <h3>{t('Team management')}</h3>
              <p>
                {t('View team members and set your name within each team.')}
              </p>
            </div>
            <ArrowRight />
          </Link>
        )}
      </div>
      {profile.role !== ROLE.SUPER_ADMIN && (
        <div className='cxc-close-account'>
          <AccountActionCard action='delete' username={profile.username} />
        </div>
      )}
    </div>
  )
}
