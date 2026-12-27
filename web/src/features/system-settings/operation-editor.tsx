import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ForbiddenError } from '@/features/errors/forbidden'
import {
  canOpenOperation,
  operationPages,
  type OperationPage,
} from '@/lib/admin-permissions'
import { requireServerSuccess } from '@/lib/server-error-message'
import { useAuthStore } from '@/stores/auth-store'

import { getSystemOptions } from './api'
import {
  defaultRatios,
  getGroupDefaults,
  getModelDefaults,
} from './billing/ratio-defaults'
import { SettingsPageFrame } from './components/settings-page'
import { AnnouncementsSection } from './content/announcements-section'
import { OperationScope } from './hooks/operation-scope'
import { getOptionValue } from './hooks/use-system-options'
import { NoticeSection } from './maintenance/notice-section'
import { RatioSettingsCard } from './models/ratio-settings-card'

export function OperationsPage({ section }: { section: string }) {
  const user = useAuthStore((s) => s.auth.user)
  const { t } = useTranslation()
  if (!user || !canOpenOperation(user, section)) return <ForbiddenError />
  return (
    <SettingsPageFrame
      key={`${user.id}-${section}`}
      title={t(operationPages[section])}
    >
      <OperationScope.Provider value={section}>
        <OperationEditor
          section={section}
          userId={user.id}
          canEditGroups={canOpenOperation(user, 'groups')}
        />
      </OperationScope.Provider>
    </SettingsPageFrame>
  )
}

function OperationEditor({
  section,
  userId,
  canEditGroups,
}: {
  section: OperationPage
  userId: number
  canEditGroups: boolean
}) {
  const { t } = useTranslation()
  const query = useQuery({
    queryKey: ['operation-options', section, userId],
    queryFn: async () => requireServerSuccess(await getSystemOptions(section)),
    enabled: section !== 'pricing',
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const pricingGroupsQuery = useQuery({
    queryKey: ['operation-options', 'groups', userId],
    queryFn: async () => requireServerSuccess(await getSystemOptions('groups')),
    enabled: section === 'pricing' && canEditGroups,
    refetchOnWindowFocus: false,
    gcTime: 0,
  })
  const options =
    section === 'pricing' ? pricingGroupsQuery.data?.data : query.data?.data
  const defaults = useMemo(() => {
    const ratios = getOptionValue(options, {
      ...defaultRatios,
      TopupGroupRatio: '{}',
      AutoGroups: '[]',
    })
    return {
      modelDefaults: getModelDefaults(ratios),
      groupDefaults: getGroupDefaults(ratios),
    }
  }, [options])
  if (section !== 'pricing') {
    if (query.isError) {
      return (
        <ErrorState
          title={t('Failed to load settings')}
          onRetry={() => void query.refetch()}
        />
      )
    }
    if (!query.data) return <LoadingState />
  }
  if (section === 'announcements') {
    const values = getOptionValue(options, {
      'console_setting.announcements_enabled': true,
      'console_setting.announcements': '[]',
      Notice: '',
    })
    return (
      <Tabs defaultValue='platform' className='cxc-admin-tabs min-h-0 gap-4'>
        <TabsList>
          <TabsTrigger value='platform'>{t('Announcements')}</TabsTrigger>
          <TabsTrigger value='service'>{t('Platform notices')}</TabsTrigger>
        </TabsList>
        <TabsContent value='platform'>
          <AnnouncementsSection
            enabled={values['console_setting.announcements_enabled']}
            data={values['console_setting.announcements']}
          />
        </TabsContent>
        <TabsContent value='service'>
          <NoticeSection defaultValue={values.Notice} />
        </TabsContent>
      </Tabs>
    )
  }
  const pricingTabs: Array<
    'channel-pricing' | 'groups' | 'models' | 'media-prices'
  > = canEditGroups
    ? ['channel-pricing', 'groups', 'models', 'media-prices']
    : ['channel-pricing', 'models', 'media-prices']
  return (
    <RatioSettingsCard
      {...defaults}
      toolPricesDefault='{}'
      visibleTabs={section === 'pricing' ? pricingTabs : ['groups']}
      titleKey={operationPages[section]}
    />
  )
}
