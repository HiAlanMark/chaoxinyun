import { useQueryClient } from '@tanstack/react-query'
import { Copy, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { SecureVerificationDialog } from '@/features/auth/secure-verification'
import { channelCredentialAccess } from '@/lib/admin-permissions'
import { copyToClipboard } from '@/lib/copy-to-clipboard'
import { useAuthStore } from '@/stores/auth-store'

import {
  updateChannelCredentials,
  type ChannelCredentialChanges,
} from '../../api'
import { useChannelKeyDisclosure } from '../../hooks/use-channel-key-disclosure'
import { channelsQueryKeys, isMultiKeyChannel } from '../../lib'
import type { Channel } from '../../types'

interface Props {
  channel: Channel
  onClose: () => void
}

function validEndpoint(value: string) {
  if (
    !value.startsWith('https://') ||
    /[\s\\?#]/.test(value) ||
    value.length > 2048
  ) {
    return false
  }
  try {
    const url = new URL(value)
    return !!url.hostname && !url.username && !url.password
  } catch {
    return false
  }
}

// Match service.NewChannelCredentialContext. Never send the replacement key to /verify.
async function digest(value?: string) {
  if (!value) return ''
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  )
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('')
}

export function ChannelCredentialsDialog({ channel, onClose }: Props) {
  const viewer = useAuthStore((s) => s.auth.user)
  const { view, write, available } = channelCredentialAccess(viewer)
  if (!available || !viewer) return null
  return (
    <CredentialEditor
      key={[viewer.id, channel.id, view, write].join('-')}
      channel={channel}
      onClose={onClose}
      view={view}
      write={write}
    />
  )
}

function CredentialEditor({
  channel,
  onClose,
  view,
  write,
}: Props & { view: boolean; write: boolean }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const {
    channelKey,
    handleRevealKey,
    hideKey,
    isChannelKeyLoading,
    verification,
  } = useChannelKeyDisclosure(view, channel.id)
  const keyId = useId()
  const urlId = useId()
  const multi = isMultiKeyChannel(channel)
  const originalURL = channel.base_url ?? ''
  const [url, setUrl] = useState(originalURL)
  const [replacement, setReplacement] = useState('')
  const [pending, setPending] = useState(false)
  const operation = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      operation.current?.abort()
      operation.current = null
    },
    []
  )
  const address = url.trim()
  const changedURL = address !== originalURL
  const invalidURL = changedURL && !validEndpoint(address)
  const newKey = replacement.trim()
  const needRotation = changedURL && !view && !newKey
  const busy = pending || isChannelKeyLoading || verification.isActive
  const canSubmit =
    write && !busy && !invalidURL && !needRotation && (!!newKey || changedURL)

  async function save() {
    if (!canSubmit || operation.current) return
    hideKey()
    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    const changes: ChannelCredentialChanges = {}
    if (newKey) changes.key = newKey
    if (changedURL) changes.base_url = address
    try {
      const [key_digest, url_digest] = await Promise.all([
        digest(changes.key),
        digest(changes.base_url),
      ])
      if (controller.signal.aborted) return
      const proof = await verification.requestVerification({
        scope: 'channel.credentials.write',
        context: { channel_id: channel.id, key_digest, url_digest },
        title: t('Verify and save'),
        description:
          t('Confirm changes to channel {{name}}.', { name: channel.name }) +
          (changes.base_url ? ` ${changes.base_url}` : ''),
      })
      if (controller.signal.aborted || !proof) return
      await updateChannelCredentials(
        channel.id,
        changes,
        proof.proof_token,
        controller.signal
      )
      void client.invalidateQueries({ queryKey: channelsQueryKeys.lists() })
      void client.invalidateQueries({
        queryKey: channelsQueryKeys.detail(channel.id),
      })
      if (controller.signal.aborted) return
      setReplacement('')
      toast.success(t('Channel updated successfully'))
      onClose()
    } catch {
      // Axios error objects may carry request bodies. Do not log or toast them.
      if (!controller.signal.aborted) toast.error(t('Failed to update channel'))
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setPending(false)
      }
    }
  }

  async function copy() {
    if (!channelKey) return
    if (await copyToClipboard(channelKey)) toast.success(t('Copied'))
    else toast.error(t('Copy failed'))
  }

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !verification.isActive && !pending) onClose()
        }}
        title={
          <span className='flex items-center gap-2'>
            <KeyRound className='text-primary size-5' aria-hidden />
            {t('Keys and upstream URL')}
          </span>
        }
        description={
          <span className='break-all'>
            #{channel.id} · {channel.name}
          </span>
        }
        contentClassName='sm:max-w-lg'
        bodyClassName='grid gap-5'
        initialFocus={false}
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              disabled={pending}
              onClick={onClose}
            >
              {t('Close')}
            </Button>
            {write && (
              <Button type='button' disabled={!canSubmit} onClick={save}>
                <ShieldCheck aria-hidden />
                {t('Verify and save')}
              </Button>
            )}
          </>
        }
      >
        <div className='bg-muted/60 text-muted-foreground rounded-lg px-3 py-2 text-sm leading-6'>
          {t(
            'Viewing and saving each require a passkey or two-factor authentication.'
          )}{' '}
          <a
            className='text-primary inline-block font-medium whitespace-nowrap hover:underline'
            href='/security'
            target='_blank'
            rel='noreferrer'
          >
            {t('Go to account security')}
          </a>
        </div>
        {view && (
          <div className='grid gap-2'>
            <div className='flex flex-wrap items-center justify-between gap-2'>
              <span className='text-sm font-medium'>{t('Current key')}</span>
              {channelKey === null ? (
                <Button
                  size='sm'
                  variant='outline'
                  type='button'
                  disabled={busy}
                  onClick={handleRevealKey}
                >
                  <Eye aria-hidden />
                  {t('Reveal full keys')}
                </Button>
              ) : (
                <div className='flex flex-wrap items-center gap-2'>
                  <Button
                    size='sm'
                    variant='outline'
                    type='button'
                    onClick={hideKey}
                  >
                    <EyeOff aria-hidden />
                    {t('Hide key')}
                  </Button>
                  <Button
                    size='sm'
                    variant='outline'
                    type='button'
                    onClick={copy}
                    disabled={!channelKey}
                  >
                    <Copy aria-hidden />
                    {t('Copy Key')}
                  </Button>
                </div>
              )}
            </div>
            {channelKey !== null && (
              <>
                <Textarea
                  aria-label={t('Current key')}
                  readOnly
                  autoComplete='off'
                  spellCheck={false}
                  value={channelKey}
                  className='max-h-40 resize-y font-mono text-sm break-all'
                />
                <p className='text-muted-foreground text-xs'>
                  {t('The key will be hidden after 60 seconds.')}
                </p>
              </>
            )}
          </div>
        )}
        {write && (
          <>
            <div className='grid gap-2'>
              <Label htmlFor={urlId}>{t('Upstream URL')}</Label>
              <Input
                id={urlId}
                type='url'
                autoComplete='off'
                spellCheck={false}
                disabled={busy}
                aria-invalid={invalidURL}
                value={url}
                placeholder={t('Default')}
                onChange={(e) => setUrl(e.target.value)}
              />
              {invalidURL && (
                <p role='alert' className='text-destructive text-xs'>
                  {t(
                    'Use an HTTPS URL without credentials, query parameters or fragments.'
                  )}
                </p>
              )}
              {!invalidURL && needRotation && (
                <p role='alert' className='text-destructive text-xs'>
                  {t(
                    'To change the URL without key access, enter a new key too.'
                  )}
                </p>
              )}
              {!invalidURL && !needRotation && changedURL && !newKey && (
                <p role='status' className='text-muted-foreground text-xs'>
                  {t('The current key will be used at the new upstream URL.')}
                </p>
              )}
            </div>
            <div className='grid gap-2'>
              <Label htmlFor={keyId}>{t('New key')}</Label>
              {multi ? (
                <Textarea
                  id={keyId}
                  autoComplete='off'
                  spellCheck={false}
                  disabled={busy}
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  className='max-h-40 resize-y font-mono text-sm break-all'
                />
              ) : (
                <Input
                  id={keyId}
                  type='password'
                  autoComplete='new-password'
                  spellCheck={false}
                  disabled={busy}
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                />
              )}
              <p className='text-muted-foreground text-xs leading-5'>
                {multi
                  ? t(
                      'One key per line. This replaces the entire pool. Leave blank to keep all keys.'
                    )
                  : t('Leave blank to keep the current key.')}
              </p>
            </div>
          </>
        )}
      </Dialog>
      <SecureVerificationDialog {...verification.dialogProps} />
    </>
  )
}
