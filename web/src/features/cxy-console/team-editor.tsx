import { useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, UserRoundPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogHeader,
  DialogFooter,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getServerErrorMessage } from '@/lib/server-error-message'

import {
  changeTeam,
  type Team,
  type Member,
  type Invitation,
  type TeamAction,
  type TeamResult,
} from './team-api'

export type TeamDialog = {
  action: Exclude<TeamAction, 'preview'>
  member?: Member
  invite?: Invitation
}
export function TeamEditor({
  team,
  dialog,
  self,
  done,
  onClose,
}: {
  team: Team | null
  dialog: TeamDialog
  self?: Member
  done: (id: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const cache = useQueryClient()
  const { action, member, invite } = dialog
  const [name, setName] = useState(
    action === 'rename' ? (team?.name ?? '') : ''
  )
  const [alias, setAlias] = useState(
    action === 'alias' ? (self?.alias ?? '') : ''
  )
  const [code, setCode] = useState('')
  const [result, setResult] = useState<TeamResult>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const title = {
    create: t('Create team'),
    join: t('Join team'),
    invite: t('Invite a member'),
    alias: t('Edit team nickname'),
    rename: t('Rename team'),
    promote: t('Make team administrator'),
    demote: t('Remove team administrator rights'),
    remove: t('Remove member'),
    leave: t('Leave team'),
    close: t('Close team'),
    revoke: t('Revoke invitation'),
  }[action]
  const person = member?.alias || ''
  const description = {
    create: t(
      'Use a nickname that other team members may see. Your mobile number stays private.'
    ),
    join: t(
      'Enter the single-use code from your team administrator. You can review the team before joining.'
    ),
    invite: t(
      'Each invitation works once for 24 hours. Only send it to the intended person.'
    ),
    alias: t('This nickname is visible only to members of this team.'),
    rename: t('All current members will see the new team name.'),
    promote: t(
      'Allow {{name}} to invite and remove regular members. This does not grant site administration or access to other accounts.',
      { name: person }
    ),
    demote: t(
      'Remove management access for {{name}} and revoke their outstanding invitations.',
      { name: person }
    ),
    remove: t(
      'Remove {{name}} from this team and cancel their outstanding invitations. Their personal account is unaffected.',
      { name: person }
    ),
    leave: t(
      'Leave {{name}} and cancel invitations you created. Your personal account is unaffected.',
      { name: team?.name }
    ),
    close: t(
      'Permanently close {{name}} and invalidate all unused invitations. Your personal account is unaffected.',
      { name: team?.name }
    ),
    revoke: t('This invitation will stop working immediately.'),
  }[action]
  const askCode = action === 'join' && !result
  const askName = action === 'rename' || action === 'create'
  const askAlias =
    action === 'create' || action === 'alias' || (action === 'join' && !!result)
  const destructive = ['remove', 'revoke', 'leave', 'close', 'demote'].includes(
    action
  )
  const confirmText = askCode ? t('Review invitation') : title
  const existingId = action === 'create' ? undefined : team?.id
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const response = await changeTeam({
        action: askCode ? 'preview' : action,
        team_id: action === 'join' ? result?.team_id : existingId,
        name: askName ? name.trim() : undefined,
        alias: askAlias ? alias.trim() : undefined,
        code: action === 'join' ? code.trim() : undefined,
        member_id: member?.id,
        invitation_id: invite?.id,
      })
      if (askCode) {
        setResult(response)
        return
      }
      if (action === 'invite') {
        setResult(response)
        void cache.invalidateQueries({ queryKey: ['customer-teams'] })
        return
      }
      toast.success(t('Team updated.'))
      done(response.team_id)
    } catch (err) {
      setError(
        getServerErrorMessage(
          err,
          t('Team data is temporarily unavailable. Please try again.')
        )
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        className='cxc-pop cxc-team-dialog'
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {result?.code ? (
          <>
            <div className='cxc-invite-code'>
              <code>{result.code}</code>
              <CopyButton
                value={result.code}
                aria-label={t('Copy invitation code')}
              />
            </div>
            <p className='cxc-team-hint'>
              <ShieldCheck size={17} />
              {t('Copy the code now. It cannot be displayed after closing.')}
            </p>
            <DialogFooter>
              <Button onClick={onClose}>{t('Done')}</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit}>
            {askCode && (
              <div>
                <Label htmlFor='team-code'>{t('Invitation code')}</Label>
                <Input
                  id='team-code'
                  required
                  autoComplete='off'
                  spellCheck={false}
                  maxLength={100}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
            )}
            {action === 'join' && result && (
              <div className='cxc-join-preview'>
                <UserRoundPlus size={20} />
                <strong>{result.name}</strong>
                <span>#{result.team_id}</span>
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  onClick={() => {
                    setResult(undefined)
                    setError('')
                  }}
                >
                  {t('Change code')}
                </Button>
              </div>
            )}
            {askName && (
              <div>
                <Label htmlFor='team-name'>{t('Team name')}</Label>
                <Input
                  autoComplete='off'
                  id='team-name'
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={32}
                />
              </div>
            )}
            {askAlias && (
              <div>
                <Label htmlFor='team-alias'>{t('Team nickname')}</Label>
                <Input
                  autoComplete='off'
                  id='team-alias'
                  required
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  maxLength={24}
                />
              </div>
            )}
            {error && <p role='alert'>{error}</p>}
            <DialogFooter>
              <Button
                type='button'
                variant='outline'
                disabled={busy}
                onClick={onClose}
              >
                {t('Cancel')}
              </Button>
              <Button
                type='submit'
                variant={destructive ? 'destructive' : 'default'}
                disabled={
                  busy ||
                  (askName && !name.trim()) ||
                  (askCode && !code.trim()) ||
                  (askAlias && !alias.trim())
                }
              >
                {busy ? t('Processing...') : confirmText}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
