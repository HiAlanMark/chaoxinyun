import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useId, useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import { Combobox } from '@/components/ui/combobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  SecureVerificationDialog,
  useSecureVerification,
} from '@/features/auth/secure-verification'
import { getGroups } from '@/features/users/api'
import { channelLifecycleAccess } from '@/lib/admin-permissions'
import { useAuthStore } from '@/stores/auth-store'

import {
  createManagedChannel,
  deleteManagedChannel,
  getChannelDefaultBaseURLs,
} from '../../api'
import { channelTypeOptionsForTaskPluginBind } from '../../constants'
import { channelsQueryKeys } from '../../lib'
import { digest, validEndpoint } from '../../lib/channel-credential-input'
import type { Channel } from '../../types'

type Props = {
  channel: Pick<Channel, 'id' | 'name'> | null
  onClose: () => void
}
const providers = channelTypeOptionsForTaskPluginBind(false).map(
  ({ label, value }) => ({ label, value: String(value) })
)
export function ManagedChannelDialog(props: Props) {
  const viewer = useAuthStore((s) => s.auth.user)
  const grant = channelLifecycleAccess(viewer)
  if (!(props.channel ? grant.remove : grant.create)) return null
  return <ChannelOperation {...props} />
}

function ChannelOperation({ channel, onClose }: Props) {
  const { t } = useTranslation()
  const verification = useSecureVerification()
  const client = useQueryClient()
  const formId = useId()
  const active = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [type, setType] = useState('1')
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [secret, setSecret] = useState('')
  const [models, setModels] = useState('')
  const [groups, setGroups] = useState(['default'])
  const [pool, setPool] = useState(false)
  const busy = pending || verification.isActive
  const { data: defaults } = useQuery({
    queryKey: channelsQueryKeys.defaultBaseURLs(),
    enabled: !channel,
    queryFn: () => getChannelDefaultBaseURLs().catch(() => null),
    staleTime: 300000,
  })
  const { data: available } = useQuery({
    queryKey: ['channel', 'managed', 'groups'],
    enabled: !channel,
    staleTime: 60000,
    queryFn: async () => {
      const result = await getGroups()
      return Array.isArray(result.data) ? result.data : ['default']
    },
  })
  const preset = defaults?.[Number(type)]
  const base = address.trim()
  const badURL = !!base && !validEndpoint(base)
  const parsed = [...new Set(models.split(/[\s,，]+/).filter(Boolean))]
  const valid =
    !!channel ||
    !!(
      name.trim() &&
      type &&
      secret.trim() &&
      parsed.length &&
      groups.length &&
      !badURL &&
      (base || preset?.startsWith('https://'))
    )
  const warning = t(
    'Are you sure you want to delete channel "{{name}}"? This action cannot be undone.',
    { name: channel?.name }
  )
  const action = channel ? t('Verify and delete') : t('Verify and create')
  useEffect(
    () => () => {
      active.current?.abort()
      active.current = null
    },
    []
  )
  async function submit() {
    if (active.current || !valid || busy) return
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    setPending(true)
    try {
      if (channel) {
        const proof = await verification.requestVerification({
          scope: 'channel.delete',
          context: { channel_id: channel.id },
          title: action,
          description: warning,
        })
        if (!proof || signal.aborted) return
        await deleteManagedChannel(channel.id, proof.proof_token, signal)
      } else {
        const data = JSON.stringify({
          name: name.trim(),
          type: Number(type),
          key: secret.trim(),
          base_url: base,
          models: parsed.join(','),
          group: groups.join(','),
        })
        const request_digest = await digest(data)
        if (signal.aborted) return
        const proof = await verification.requestVerification({
          scope: 'channel.create',
          context: { request_digest },
          title: action,
          description: `${name.trim()} · ${base || preset}`,
        })
        if (!proof || signal.aborted) return
        await createManagedChannel(data, proof.proof_token, signal)
      }
      void client.invalidateQueries({ queryKey: channelsQueryKeys.lists() })
      if (signal.aborted) return
      setSecret('')
      toast.success(
        channel
          ? t('Channel deleted successfully')
          : t('Channel created successfully')
      )
      onClose()
    } catch {
      if (!signal.aborted) {
        toast.error(
          channel
            ? t('Failed to delete channel')
            : t(
                'Check the provider, HTTPS URL, key and models, then try again.'
              )
        )
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !busy) onClose()
        }}
        initialFocus={false}
        title={channel ? t('Delete Channel') : t('Create Channel')}
        description={
          channel ? (
            <span className='break-all'>
              #{channel.id} · {channel.name}
            </span>
          ) : (
            t('Set the provider, models and billing groups for one channel.')
          )
        }
        contentClassName='sm:max-w-xl'
        bodyClassName='grid gap-4'
        footer={
          <>
            <Button
              type='button'
              variant='outline'
              disabled={busy}
              onClick={onClose}
            >
              {t('Cancel')}
            </Button>
            <Button
              type='button'
              variant={channel ? 'destructive' : 'default'}
              disabled={busy || !valid}
              onClick={submit}
            >
              {channel ? <Trash2 aria-hidden /> : <ShieldCheck aria-hidden />}
              {action}
            </Button>
          </>
        }
      >
        {channel ? (
          <p className='text-sm leading-relaxed break-all'>{warning}</p>
        ) : (
          <>
            <div className='grid gap-4 sm:grid-cols-2'>
              <div className='grid min-w-0 gap-2'>
                <Label htmlFor={`${formId}-name`}>{t('Channel name')}</Label>
                <Input
                  id={`${formId}-name`}
                  value={name}
                  disabled={busy}
                  autoComplete='off'
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className='grid min-w-0 gap-2'>
                <Label htmlFor={`${formId}-type`}>{t('Channel type')}</Label>
                <Combobox
                  id={`${formId}-type`}
                  options={providers}
                  value={type}
                  disabled={busy}
                  allowCustomValue={false}
                  onValueChange={(v) => {
                    if (v && v !== type) {
                      setType(v)
                      setAddress('')
                      setSecret('')
                    }
                  }}
                />
              </div>
            </div>
            <div className='grid gap-2'>
              <Label htmlFor={`${formId}-url`}>{t('Upstream URL')}</Label>
              <Input
                id={`${formId}-url`}
                type='url'
                spellCheck={false}
                autoComplete='off'
                disabled={busy}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={preset || 'https://'}
                aria-invalid={badURL}
              />
              {badURL && (
                <p role='alert' className='text-destructive text-xs'>
                  {t(
                    'Use an HTTPS URL without credentials, query parameters or fragments.'
                  )}
                </p>
              )}
            </div>
            <div className='grid gap-2'>
              <div className='flex items-center justify-between'>
                <Label htmlFor={`${formId}-key`}>{t('API key')}</Label>
                <Button
                  variant='link'
                  size='sm'
                  type='button'
                  disabled={busy}
                  aria-pressed={pool}
                  onClick={() => {
                    setSecret('')
                    setPool(!pool)
                  }}
                >
                  {pool ? t('Single key') : t('Multiple keys')}
                </Button>
              </div>
              {pool ? (
                <Textarea
                  id={`${formId}-key`}
                  disabled={busy}
                  autoComplete='off'
                  spellCheck={false}
                  value={secret}
                  placeholder={t('One key per line')}
                  onChange={(e) => setSecret(e.target.value)}
                />
              ) : (
                <Input
                  id={`${formId}-key`}
                  disabled={busy}
                  type='password'
                  autoComplete='new-password'
                  spellCheck={false}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              )}
            </div>
            <div className='grid gap-2'>
              <Label htmlFor={`${formId}-models`}>{t('Models')}</Label>
              <Textarea
                id={`${formId}-models`}
                disabled={busy}
                spellCheck={false}
                placeholder={t(
                  'Separate model IDs with commas or line breaks.'
                )}
                value={models}
                onChange={(e) => setModels(e.target.value)}
              />
            </div>
            <div className='grid gap-2'>
              <span className='text-sm font-medium'>{t('Groups')}</span>
              <MultiSelect
                options={(available ?? ['default']).map((value) => ({
                  value,
                  label: value,
                }))}
                selected={groups}
                onChange={setGroups}
                disabled={busy}
              />
            </div>
          </>
        )}
      </Dialog>
      <SecureVerificationDialog {...verification.dialogProps} />
    </>
  )
}
