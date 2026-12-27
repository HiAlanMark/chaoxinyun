import type { TFunction } from 'i18next'
import type { LucideIcon } from 'lucide-react'
import { createContext } from 'react'

export const SectionContext = createContext<{
  description: string
  icon: LucideIcon
} | null>(null)

export function describeSection(path: string, t: TFunction) {
  switch (path) {
    case '/dashboard/overview':
      return t('Monitor balance, usage, and request volume')
    case '/keys':
      return t(
        'Create a separate key for each application and control its access and spending.'
      )
    case '/dashboard/models':
      return t('Track token usage, requests and charges by model over time.')
    case '/media-library':
      return t('Manage assets, storage and daily traffic.')
    case '/media-admin':
      return t('Review customer storage, expiry and usage by account.')
    case '/teams':
      return t(
        'Create a team, join with an invitation or manage existing members.'
      )
    case '/wallet':
      return t(
        'Check your balance and manage top-ups, subscriptions and rewards.'
      )
    case '/wallet?view=invite':
      return t(
        'Track invited users and transfer eligible rewards to your balance.'
      )
    case '/wallet?show_history=true':
      return t('Find a payment by order number and confirm its status.')
    case '/playground':
      return t('Choose a model, adjust its parameters and test your prompt.')
    case '/profile':
      return t('Review your account details and manage your display name.')
    case '/profile?view=preferences':
      return t('Manage platform alerts and your notification destinations.')
    case '/security':
      return t(
        'Manage your phone, password, two-step verification and active sessions.'
      )
    case '/channels':
      return t(
        'Check availability and adjust routing by priority, group and weight.'
      )
    case '/models/metadata':
      return t(
        'Manage model IDs, providers, capabilities and public catalog information.'
      )
    case '/users':
      return t('Review member access, balances, groups and account status.')
    case '/redemption-codes':
      return t(
        'Create credit codes and check their validity and redemption status.'
      )
    case '/subscriptions':
      return t('Manage plans, renewal periods, access groups and quotas.')
    case '/system-info':
      return t('Check service health, runtime information and resource usage.')
    case '/task-plugins':
      return t('Configure integrations and monitor loaded plugins.')
    case '/request-processing':
      return t(
        'Set the rules applied to requests before forwarding them upstream.'
      )
    case '/system-settings/site':
      return t(
        'Changes to platform settings apply to all users. Review them before saving.'
      )
    case '/usage-logs/common':
      return t(
        'Search by model, key or request ID and export matching usage records.'
      )
    case '/usage-logs/task':
      return t('Track asynchronous generation jobs and review their results.')
    case '/usage-logs/audit':
      return t('Review account and platform activity by time and action.')
    case '/operations/pricing':
      return t(
        'Configure public passages, upstream bundles, official base prices, and customer user-group discount sheets.'
      )
    case '/operations/groups':
      return t(
        'Manage customer user groups, global default discount rates, and whitelist access rules.'
      )
    case '/operations/announcements':
      return t(
        'Publish console dashboard announcements and platform-wide service notices.'
      )
    default:
      return ''
  }
}
