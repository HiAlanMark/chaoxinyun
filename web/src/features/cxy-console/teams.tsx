import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  UsersRound,
  UserPlus,
  UserRound,
  ShieldCheck,
  Pencil,
  LogIn,
  LogOut,
  LockKeyhole,
  CircleAlert,
  RefreshCw,
  Search,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { SectionPageLayout } from '@/components/layout/components/section-page-layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toIntlLocale } from '@/i18n/languages'
import { getServerErrorMessage } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { readTeams } from './team-api'
import { TeamEditor, type TeamDialog } from './team-editor'

import './teams.css'

export function TeamPage() {
  const { t, i18n } = useTranslation()
  const id = useAuthStore((s) => s.auth.user?.id)
  const [selected, select] = useState(0)
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<TeamDialog>()
  const cache = useQueryClient()
  const teams = useQuery({
    queryKey: ['customer-teams', id, selected],
    enabled: !!id,
    queryFn: ({ signal }) => readTeams(selected, signal),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const data = teams.data
  const active = data?.active
  const me = data?.members.find((m) => m.self)
  const manager = me?.owner || me?.manager
  const members = data?.members.filter((m) =>
    m.alias.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
  )
  const dateFmt = new Intl.DateTimeFormat(
    toIntlLocale(i18n.resolvedLanguage || i18n.language),
    {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }
  )
  function switchTo(teamId: number) {
    select(teamId)
    setDialog(undefined)
    setQuery('')
  }
  function refresh(teamId: number) {
    switchTo(teamId)
    void cache.invalidateQueries({ queryKey: ['customer-teams', id] })
  }
  const buttons = (
    <>
      <Button variant='outline' onClick={() => setDialog({ action: 'join' })}>
        <LogIn />
        {t('Join team')}
      </Button>
      <Button onClick={() => setDialog({ action: 'create' })}>
        <Plus />
        {t('Create team')}
      </Button>
    </>
  )
  function memberRole(m: { owner: boolean; manager: boolean }) {
    if (m.owner) return t('Team owner')
    return m.manager ? t('Team administrator') : t('Team member')
  }
  function renderTeam() {
    if (teams.isPending) {
      return (
        <div className='cxc-panel cxc-team-center' role='status'>
          {t('Loading...')}
        </div>
      )
    }
    if (teams.isError || !data) {
      return (
        <section className='cxc-panel cxc-team-center' role='alert'>
          <CircleAlert />
          <h3>{t('Unable to open the team')}</h3>
          <p>
            {getServerErrorMessage(
              teams.error,
              t('Team data is temporarily unavailable. Please try again.')
            )}
          </p>
          <Button
            variant='outline'
            onClick={() => (selected ? switchTo(0) : void teams.refetch())}
          >
            <RefreshCw />
            {selected ? t('All teams') : t('Retry')}
          </Button>
        </section>
      )
    }
    if (!active) {
      return (
        <>
          <section className='cxc-panel cxc-team-welcome'>
            <div>
              <h3>{t('Work with your team')}</h3>
              <p>
                {t(
                  'Set up a member directory for your project, or use a code to join an existing team.'
                )}
              </p>
              <div>{buttons}</div>
            </div>
            <div aria-hidden='true' className='cxc-team-art'>
              <UsersRound />
              <UserRound />
              <ShieldCheck />
            </div>
          </section>
          <section className='cxc-team-help'>
            {[
              {
                Icon: UserPlus,
                title: t('Invite members'),
                copy: t(
                  'Send a single-use invitation code to a teammate. Unused codes expire in 24 hours.'
                ),
              },
              {
                Icon: ShieldCheck,
                title: t('Manage roles'),
                copy: t(
                  'Owners can appoint administrators to invite and remove regular members.'
                ),
              },
              {
                Icon: LockKeyhole,
                title: t('Keep personal accounts separate'),
                copy: t(
                  'Members only share team nicknames and roles. API keys, logs and balances stay private.'
                ),
              },
            ].map(({ Icon, title, copy }) => (
              <div className='cxc-panel' key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{copy}</p>
              </div>
            ))}
          </section>
        </>
      )
    }
    return (
      <>
        <section className='cxc-panel cxc-team-meta'>
          <div className='cxc-team-meta-main'>
            <div>
              <UsersRound />
            </div>
            <div>
              {data.teams.length > 1 ? (
                <CloudSelect
                  label={t('Switch team')}
                  value={String(active.id)}
                  options={data.teams.map((item) => ({
                    value: String(item.id),
                    label: `${item.name} · #${item.id}`,
                  }))}
                  onChange={(value) => switchTo(Number(value))}
                />
              ) : (
                <h3>{active.name}</h3>
              )}
              <p>
                {t('Team ID')} #{active.id} ·{' '}
                {t('{{count}} team members', {
                  count: data.members.length,
                })}
              </p>
            </div>
          </div>
          <div className='cxc-team-inline'>
            <Button
              variant='outline'
              size='sm'
              onClick={() => setDialog({ action: 'alias' })}
            >
              <Pencil />
              {t('Edit team nickname')}
            </Button>
            {me?.owner && (
              <Button
                variant='outline'
                size='sm'
                onClick={() => setDialog({ action: 'rename' })}
              >
                {t('Rename team')}
              </Button>
            )}
            {manager && (
              <Button size='sm' onClick={() => setDialog({ action: 'invite' })}>
                <UserPlus />
                {t('Invite a member')}
              </Button>
            )}
          </div>
        </section>
        <section className='cxc-panel'>
          <div className='cxc-team-heading'>
            <h3>{t('Team members')}</h3>
            <label>
              <Search size={16} />
              <Input
                type='search'
                aria-label={t('Search team members')}
                placeholder={t('Search team members')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className='cxc-record-table cxc-member-list'>
            <Table aria-label={t('Team members')}>
              <TableHeader>
                <TableRow>
                  <TableHead scope='col'>{t('Team nickname')}</TableHead>
                  <TableHead scope='col'>{t('Role')}</TableHead>
                  <TableHead scope='col'>{t('Time')}</TableHead>
                  {manager && (
                    <TableHead scope='col' className='cxc-record-action'>
                      {t('Actions')}
                    </TableHead>
                  )}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members?.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell>
                      <strong>
                        <UserRound size={17} />
                        {m.alias}
                        {m.self && <small>{t('You')}</small>}
                      </strong>
                    </TableCell>
                    <TableCell data-name={t('Role')}>
                      <span className='cxc-team-role'>{memberRole(m)}</span>
                    </TableCell>
                    <TableCell data-name={t('Time')}>
                      <time
                        dateTime={new Date(m.created_at * 1000).toISOString()}
                      >
                        {t('Joined {{date}}', {
                          date: dateFmt.format(m.created_at * 1000),
                        })}
                      </time>
                    </TableCell>
                    {manager && (
                      <TableCell className='cxc-record-action'>
                        <div className='cxc-team-inline'>
                          {me?.owner && !m.owner && (
                            <Button
                              variant='ghost'
                              size='sm'
                              onClick={() =>
                                setDialog({
                                  action: m.manager ? 'demote' : 'promote',
                                  member: m,
                                })
                              }
                            >
                              {m.manager
                                ? t('Remove team administrator rights')
                                : t('Make team administrator')}
                            </Button>
                          )}
                          {manager &&
                            !m.owner &&
                            !m.self &&
                            (me?.owner || !m.manager) && (
                              <Button
                                size='sm'
                                variant='ghost'
                                className='text-destructive'
                                onClick={() =>
                                  setDialog({ action: 'remove', member: m })
                                }
                              >
                                {t('Remove member')}
                              </Button>
                            )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {!members?.length && (
              <p role='status'>{t('No matching team members.')}</p>
            )}
          </div>
        </section>
        {manager && (
          <section className='cxc-panel'>
            <h3>{t('Pending invitations')}</h3>
            {data.invitations.length ? (
              <div className='cxc-record-table'>
                <Table aria-label={t('Pending invitations')}>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope='col'>{t('Invitation')}</TableHead>
                      <TableHead scope='col'>{t('Expires at')}</TableHead>
                      <TableHead scope='col' className='cxc-record-action'>
                        {t('Actions')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.invitations.map((invite) => (
                      <TableRow key={invite.id}>
                        <TableCell>
                          {t('Invitation')} #{invite.id}
                        </TableCell>
                        <TableCell data-name={t('Expires at')}>
                          <time
                            dateTime={new Date(
                              invite.expires_at * 1000
                            ).toISOString()}
                          >
                            {dateFmt.format(invite.expires_at * 1000)}
                          </time>
                        </TableCell>
                        <TableCell className='cxc-record-action'>
                          <Button
                            size='sm'
                            variant='outline'
                            onClick={() =>
                              setDialog({ action: 'revoke', invite })
                            }
                          >
                            {t('Revoke invitation')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <p>
                {t(
                  'No active invitations. Each invitation is valid for 24 hours.'
                )}
              </p>
            )}
          </section>
        )}
        <section className='cxc-team-bottom'>
          <p>
            <LockKeyhole size={16} />
            {t(
              'Members only share team nicknames and roles. API keys, logs and balances stay private.'
            )}
          </p>
          {(!me?.owner || data.members.length === 1) && (
            <Button
              variant='ghost'
              size='sm'
              className='text-destructive'
              onClick={() =>
                setDialog({ action: me?.owner ? 'close' : 'leave' })
              }
            >
              <LogOut />
              {me?.owner ? t('Close team') : t('Leave team')}
            </Button>
          )}
        </section>
      </>
    )
  }

  return (
    <SectionPageLayout stackActionsOnMobile>
      <SectionPageLayout.Title>{t('Team management')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        {active && !teams.isError && buttons}
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div className='cxc-teams'>
          {renderTeam()}
          {dialog && !teams.isError && (
            <TeamEditor
              key={dialog.action}
              team={active ?? null}
              self={me}
              dialog={dialog}
              onClose={() => setDialog(undefined)}
              done={refresh}
            />
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
