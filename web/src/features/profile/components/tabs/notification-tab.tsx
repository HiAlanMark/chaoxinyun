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
import {
  Bell,
  Loader2,
  Mail,
  Server,
  Webhook,
  CircleCheck,
  RotateCcw,
  BellRing,
  Wallet,
  SlidersHorizontal,
  Check,
} from 'lucide-react'
import { useState, useEffect, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  SettingsControlChildren,
  SettingsControlGroup,
  SettingsSwitchField,
} from '@/features/system-settings/components/settings-form-layout'
import { getCurrencyLabel } from '@/lib/currency'
import {
  formatQuota,
  parseQuotaFromDollars,
  quotaUnitsToDollars,
} from '@/lib/format'
import { handleServerError } from '@/lib/handle-server-error'
import { ROLE } from '@/lib/roles'

import { updateUserSettings } from '../../api'
import { NOTIFICATION_METHODS } from '../../constants'
import { normalizeUserSettings } from '../../lib/user-settings'
import type { UserProfile, NotifyType } from '../../types'

const NOTIFICATION_ICONS: Record<NotifyType, typeof Mail> = {
  email: Mail,
  webhook: Webhook,
  bark: Bell,
  gotify: Server,
}

// ============================================================================
// Settings Tab Component
// ============================================================================

interface NotificationTabProps {
  profile: UserProfile | null
  onUpdate: () => void
  /** Whether the site sends low balance reminders at all */
  quotaRemindEnabled: boolean
  /** The site default reminder threshold, in quota units */
  quotaRemindThreshold: number
}

export function NotificationTab({
  profile,
  onUpdate,
  quotaRemindEnabled,
  quotaRemindThreshold,
}: NotificationTabProps) {
  const { t } = useTranslation()
  const role = profile?.role ?? 0
  const isAdmin = role >= ROLE.ADMIN
  const [loading, setLoading] = useState(false)
  const [settings, setSettings] = useState(() => normalizeUserSettings())
  const [thresholdInput, setThresholdInput] = useState('')

  // Update form field helper
  const updateField = useCallback(
    <K extends keyof typeof settings>(
      field: K,
      value: (typeof settings)[K]
    ) => {
      setSettings((prev) => ({ ...prev, [field]: value }))
    },
    []
  )

  const restore = useCallback(() => {
    const next = normalizeUserSettings(profile?.setting)
    setSettings(next)
    // 0 means the site default and shows as an empty input.
    setThresholdInput(
      next.quota_warning_threshold
        ? String(
            Number(
              quotaUnitsToDollars(next.quota_warning_threshold).toPrecision(14)
            )
          )
        : ''
    )
  }, [profile?.setting])
  useEffect(() => {
    restore()
  }, [restore])

  const handleSave = async () => {
    try {
      setLoading(true)
      const { record_ip_log: _recordIpLog, ...notificationSettings } = settings
      const response = await updateUserSettings(notificationSettings)

      if (response.success) {
        toast.success(t('Settings updated successfully'))
        onUpdate()
      } else {
        handleServerError(response, t('Failed to update settings'))
      }
    } catch (error) {
      handleServerError(error, t('Failed to update settings'))
    } finally {
      setLoading(false)
    }
  }

  const notifyType = settings.notify_type
  // Switches the user never chose: reminders stay on, and root alone gets
  // channel notifications.
  const quotaWarningEnabled = settings.quota_warning_enabled ?? true
  const channelNotifyEnabled =
    settings.channel_notify_enabled ?? role >= ROLE.SUPER_ADMIN

  const method =
    NOTIFICATION_METHODS.find((item) => item.value === notifyType) ??
    NOTIFICATION_METHODS[0]
  const count =
    Number(quotaRemindEnabled && quotaWarningEnabled) +
    Number(isAdmin && channelNotifyEnabled) +
    Number(isAdmin && !!settings.upstream_model_update_notify_enabled)
  const activeThreshold =
    settings.quota_warning_threshold || quotaRemindThreshold
  const changeThreshold = (input: string) => {
    setThresholdInput(input)
    updateField(
      'quota_warning_threshold',
      input.trim() === '' ? 0 : parseQuotaFromDollars(Number(input))
    )
  }
  const hasDelivery = {
    email: !!(settings.notification_email?.trim() || profile?.email),
    gotify: !!(settings.gotify_url && settings.gotify_token),
    webhook: !!settings.webhook_url,
    bark: !!settings.bark_url,
  }[method.value]
  return (
    <form
      className='cxc-pref-grid'
      onSubmit={(e) => {
        e.preventDefault()
        void handleSave()
      }}
    >
      <div className='cxc-pref-main'>
        {!quotaRemindEnabled && !isAdmin && (
          <p className='cxc-panel'>
            {t('No notifications are available to you right now')}
          </p>
        )}
        {(quotaRemindEnabled || isAdmin) && (
          <>
            <section className='cxc-panel cxc-pref-methods'>
              <h2>
                <Mail size={18} />
                {t('Notification Method')}
              </h2>
              <div
                className='cxc-pref-choices'
                role='group'
                aria-label={t('Notification Method')}
              >
                {NOTIFICATION_METHODS.map((item) => {
                  const Icon = NOTIFICATION_ICONS[item.value]
                  return (
                    <button
                      key={item.value}
                      type='button'
                      aria-pressed={notifyType === item.value}
                      onClick={() => updateField('notify_type', item.value)}
                    >
                      <Icon size={18} />
                      <span>{t(item.label)}</span>
                      {notifyType === item.value && <Check size={14} />}
                    </button>
                  )
                })}
              </div>
              <div className='cxc-pref-fields'>
                {/* Email Settings */}
                {notifyType === 'email' && (
                  <div className='space-y-1.5'>
                    <Label htmlFor='notifyEmail'>
                      {t('Notification Email')}
                    </Label>
                    <Input
                      id='notifyEmail'
                      type='email'
                      className='h-9'
                      value={settings.notification_email}
                      onChange={(e) =>
                        updateField('notification_email', e.target.value)
                      }
                      placeholder={t('Leave empty to use account email')}
                    />
                  </div>
                )}

                {/* Webhook Settings */}
                {notifyType === 'webhook' && (
                  <>
                    <div className='space-y-1.5'>
                      <Label htmlFor='webhookUrl'>{t('Webhook URL')}</Label>
                      <Input
                        id='webhookUrl'
                        type='url'
                        className='h-9'
                        value={settings.webhook_url}
                        onChange={(e) =>
                          updateField('webhook_url', e.target.value)
                        }
                        placeholder={t('https://example.com/webhook')}
                      />
                    </div>
                    <div className='space-y-1.5'>
                      <Label htmlFor='webhookSecret'>
                        {t('Webhook Secret')}
                      </Label>
                      <PasswordInput
                        id='webhookSecret'
                        value={settings.webhook_secret}
                        onChange={(e) =>
                          updateField('webhook_secret', e.target.value)
                        }
                        placeholder={t('Enter secret key')}
                      />
                    </div>
                  </>
                )}

                {/* Bark Settings */}
                {notifyType === 'bark' && (
                  <div className='space-y-1.5'>
                    <Label htmlFor='barkUrl'>{t('Bark Push URL')}</Label>
                    <Input
                      id='barkUrl'
                      type='url'
                      className='h-9'
                      value={settings.bark_url}
                      onChange={(e) => updateField('bark_url', e.target.value)}
                      placeholder={t(
                        'https://api.day.app/yourkey/{{title}}/{{content}}'
                      )}
                    />
                    <p className='text-muted-foreground text-xs'>
                      {t('Template variables:')} {'{{title}}'}, {'{{content}}'}
                    </p>
                  </div>
                )}

                {/* Gotify Settings */}
                {notifyType === 'gotify' && (
                  <>
                    <div className='space-y-1.5'>
                      <Label htmlFor='gotifyUrl'>
                        {t('Gotify Server URL')}
                      </Label>
                      <Input
                        id='gotifyUrl'
                        type='url'
                        className='h-9'
                        value={settings.gotify_url}
                        onChange={(e) =>
                          updateField('gotify_url', e.target.value)
                        }
                        placeholder={t('https://gotify.example.com')}
                      />
                      <p className='text-muted-foreground text-xs'>
                        {t('Enter the full URL of your Gotify server')}
                      </p>
                    </div>
                    <div className='space-y-1.5'>
                      <Label htmlFor='gotifyToken'>
                        {t('Gotify Application Token')}
                      </Label>
                      <PasswordInput
                        id='gotifyToken'
                        value={settings.gotify_token}
                        onChange={(e) =>
                          updateField('gotify_token', e.target.value)
                        }
                        placeholder={t('Enter application token')}
                      />
                      <p className='text-muted-foreground text-xs'>
                        {t('Token obtained from your Gotify application')}
                      </p>
                    </div>
                    <div className='space-y-1.5'>
                      <Label htmlFor='gotifyPriority'>
                        {t('Message Priority')}
                      </Label>
                      <Input
                        id='gotifyPriority'
                        type='number'
                        className='h-9'
                        min='0'
                        max='10'
                        value={settings.gotify_priority}
                        onChange={(e) =>
                          updateField('gotify_priority', Number(e.target.value))
                        }
                        placeholder='5'
                      />
                      <p className='text-muted-foreground text-xs'>
                        {t(
                          'Priority level from 0 (lowest) to 10 (highest), default is 5'
                        )}
                      </p>
                    </div>
                    <div className='bg-muted/50 rounded-lg border p-3 sm:p-4'>
                      <h5 className='mb-1.5 text-sm font-medium sm:mb-2'>
                        {t('Setup Instructions')}
                      </h5>
                      <ol className='text-muted-foreground space-y-1 text-xs'>
                        <li>
                          {t('1. Create an application in your Gotify server')}
                        </li>
                        <li>{t('2. Copy the application token')}</li>
                        <li>
                          {t('3. Enter your Gotify server URL and token above')}
                        </li>
                      </ol>
                      <p className='text-muted-foreground mt-3 text-xs'>
                        {t('Learn more:')}{' '}
                        <a
                          href='https://gotify.net/'
                          target='_blank'
                          rel='noopener noreferrer'
                          className='text-primary underline underline-offset-4'
                        >
                          {t('Gotify Documentation')}
                        </a>
                      </p>
                    </div>
                  </>
                )}

                {notifyType === 'email' && !profile?.email && (
                  <p className='cxc-pref-note'>
                    {t(
                      'Add an email address to receive alerts. You will still sign in with your phone.'
                    )}
                  </p>
                )}
              </div>
            </section>
            <section className='cxc-panel cxc-pref-subscriptions'>
              <h2>
                <BellRing size={18} />
                {t('Notifications to receive')}
              </h2>
              <SettingsControlGroup>
                {quotaRemindEnabled && (
                  <>
                    <SettingsSwitchField
                      controlId='quotaWarningEnabled'
                      label={t('Low balance reminder')}
                      description={t(
                        'Remind me once when my balance drops below the threshold'
                      )}
                      checked={quotaWarningEnabled}
                      onCheckedChange={(checked) =>
                        updateField('quota_warning_enabled', checked)
                      }
                    />
                    {quotaWarningEnabled && (
                      <SettingsControlChildren className='space-y-1.5 pb-1'>
                        <Label htmlFor='threshold'>
                          {t('Reminder threshold')} ({getCurrencyLabel()})
                        </Label>
                        <div className='cxc-pref-threshold'>
                          <Input
                            id='threshold'
                            type='number'
                            className='h-9'
                            min={0}
                            step='any'
                            value={thresholdInput}
                            onChange={(e) => changeThreshold(e.target.value)}
                            placeholder={String(
                              Number(
                                quotaUnitsToDollars(
                                  quotaRemindThreshold
                                ).toPrecision(14)
                              )
                            )}
                          />
                          {[10, 50, 100].map((amount) => (
                            <button
                              type='button'
                              key={amount}
                              onClick={() => changeThreshold(String(amount))}
                              aria-pressed={Number(thresholdInput) === amount}
                            >
                              ¥{amount}
                            </button>
                          ))}
                        </div>
                        <p className='text-muted-foreground text-xs'>
                          {t(
                            'Leave empty to use the site default ({{amount}})',
                            {
                              amount: formatQuota(quotaRemindThreshold),
                            }
                          )}
                        </p>
                      </SettingsControlChildren>
                    )}
                  </>
                )}
                {isAdmin && (
                  <>
                    <SettingsSwitchField
                      controlId='channelNotify'
                      label={t('Channel notifications')}
                      description={t(
                        'When a channel is disabled or re-enabled automatically, or a test of all channels finishes'
                      )}
                      checked={channelNotifyEnabled}
                      onCheckedChange={(checked) =>
                        updateField('channel_notify_enabled', checked)
                      }
                    />
                    <SettingsSwitchField
                      controlId='upstreamModelUpdateNotify'
                      label={t('Upstream Model Updates')}
                      description={t(
                        'Only available for admins. When enabled, you will receive a summary notification via your selected method when the scheduled model check detects upstream model changes or check failures.'
                      )}
                      checked={settings.upstream_model_update_notify_enabled}
                      onCheckedChange={(checked) =>
                        updateField(
                          'upstream_model_update_notify_enabled',
                          checked
                        )
                      }
                    />
                  </>
                )}
              </SettingsControlGroup>
            </section>
          </>
        )}
        <section className='cxc-panel cxc-pref-other'>
          <h2>
            <SlidersHorizontal size={18} />
            {t('Model access preferences')}
          </h2>
          <SettingsControlGroup>
            <SettingsSwitchField
              controlId='acceptUnsetPrice'
              label={t('Accept Unpriced Models')}
              description={t('Allow using models without price configuration')}
              checked={settings.accept_unset_model_ratio_model}
              onCheckedChange={(checked) =>
                updateField('accept_unset_model_ratio_model', checked)
              }
            />
          </SettingsControlGroup>
        </section>
      </div>
      <aside className='cxc-pref-summary cxc-panel'>
        <h2>
          <CircleCheck size={18} />
          {t('Your preferences')}
        </h2>
        <div className='cxc-pref-balance'>
          <span>
            <Wallet size={16} />
            {t('Current Balance')}
          </span>
          <strong>{formatQuota(profile?.quota ?? 0)}</strong>
        </div>
        <dl>
          {(quotaRemindEnabled || isAdmin) && (
            <>
              <div>
                <dt>{t('Delivery channel')}</dt>
                <dd>{t(method.label)}</dd>
              </div>
              <div>
                <dt>{t('Delivery address')}</dt>
                <dd data-ready={hasDelivery}>
                  {hasDelivery ? t('Configured') : t('Not configured')}
                </dd>
              </div>
              <div>
                <dt>{t('Enabled alerts')}</dt>
                <dd>{count}</dd>
              </div>
            </>
          )}
          {quotaRemindEnabled && (
            <div>
              <dt>{t('Balance alert below')}</dt>
              <dd>
                {quotaWarningEnabled ? formatQuota(activeThreshold) : t('Off')}
              </dd>
            </div>
          )}
        </dl>
        <div className='cxc-pref-save'>
          <Button type='submit' disabled={loading}>
            {loading && <Loader2 className='size-4 animate-spin' />}
            {loading ? t('Saving...') : t('Save Settings')}
          </Button>
          <button
            type='button'
            className='cxc-link'
            onClick={restore}
            disabled={loading}
          >
            <RotateCcw size={14} />
            {t('Revert edits')}
          </button>
        </div>
      </aside>
    </form>
  )
}
