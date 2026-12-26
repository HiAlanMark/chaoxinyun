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
import { BookOpen, CircleAlert, RefreshCw, ReceiptText } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { ChannelChoice } from '@/features/pricing/components/channel-choice'
import { usePricingData } from '@/features/pricing/hooks/use-pricing-data'
import { modelGuideURL, modelPricingURL } from '@/lib/site-pages'
import { useAuthStore } from '@/stores/auth-store'

import './playground.css'
import { PlaygroundChat } from './components/chat/playground-chat'
import {
  PlaygroundInput,
  type PlaygroundDraft,
} from './components/input/playground-input'
import {
  useChatHandler,
  usePlaygroundConversation,
  usePlaygroundOptions,
  usePlaygroundState,
} from './hooks'

export function Playground({
  requestedModel,
}: { requestedModel?: string } = {}) {
  const account = useAuthStore((s) => s.auth.user?.id)
  return <ChatWorkspace key={account} requestedModel={requestedModel} />
}

function ChatWorkspace({ requestedModel }: { requestedModel?: string }) {
  const { t } = useTranslation()
  const draftRef = useRef<PlaygroundDraft>(null)
  const {
    config,
    parameterEnabled,
    messages,
    isLoadingMessages,
    updateMessages,
    updateConfig,
    updateParameterEnabled,
    clearMessages,
  } = usePlaygroundState()

  const catalog = usePricingData()
  const [selected, setSelected] = useState<{
    model: string
    group: string
    accountGroup: string
    id: number
  }>()
  const offers =
    catalog.models.find((m) => m.model_name === config.model)?.channels ?? []
  const required = offers.some((o) => o.configured)
  const choices = offers.filter(
    (o) =>
      (!o.routing_groups ||
        config.group === 'auto' ||
        o.routing_groups.includes(config.group)) &&
      (!o.price.supported_endpoint_types?.length ||
        o.price.supported_endpoint_types.some(
          (k) => catalog.endpointMap[k]?.path === '/v1/chat/completions'
        ))
  )
  const channelID =
    required &&
    selected?.model === config.model &&
    selected.group === config.group &&
    selected.accountGroup === catalog.pricingGroup &&
    selected.id > 0
      ? choices.find((o) => o.channel_id === selected.id)?.channel_id
      : undefined
  const blocked = catalog.isLoading || !!catalog.error
  const { sendChat, stopGeneration, isGenerating } = useChatHandler({
    channelID,
    config,
    parameterEnabled,
    onMessageUpdate: updateMessages,
  })

  const {
    editingMessageKey,
    handleSendMessage,
    handleRegenerateMessage,
    handleEditMessage,
    handleEditOpenChange,
    applyEdit,
    handleDeleteMessage,
  } = usePlaygroundConversation({
    messages,
    updateMessages,
    sendChat,
  })

  const handleClearMessages = () => {
    handleEditOpenChange(false)
    clearMessages()
  }

  const {
    models,
    groups,
    ready,
    failed,
    retry,
    switchToDefault,
    isLoadingModels,
    requestUnavailable,
  } = usePlaygroundOptions({
    requestedModel,
    currentGroup: config.group,
    currentModel: config.model,
    updateConfig,
  })

  const unavailable =
    !isLoadingModels && (failed || !models.length || !groups.length)
  const activeId = ready ? config.model : ''
  const docs = activeId ? modelGuideURL(activeId) : '/guide/models'
  const pricing = activeId ? modelPricingURL(activeId) : '/pricing'
  const warn = requestUnavailable && requestedModel
  let issue = t('No chat models are available in this group.')
  if (failed) issue = t('Could not load the model list.')
  else if (!groups.length) issue = t('No available groups')
  return (
    <SectionPageLayout fixedContent>
      <SectionPageLayout.Title>{t('Playground')}</SectionPageLayout.Title>
      <SectionPageLayout.Actions>
        <Button
          className='cx-play-link'
          aria-label={t('Model pricing')}
          title={t('Model pricing')}
          variant='outline'
          size='sm'
          render={<a href={pricing} />}
        >
          <ReceiptText aria-hidden='true' />
          <span>{t('Model pricing')}</span>
        </Button>
        <Button
          className='cx-play-link'
          aria-label={t('API reference')}
          title={t('API reference')}
          variant='outline'
          size='sm'
          render={<a href={docs} />}
        >
          <BookOpen aria-hidden='true' />
          <span>{t('API reference')}</span>
        </Button>
      </SectionPageLayout.Actions>
      <SectionPageLayout.Content>
        <div
          className='cx-playground relative flex size-full min-h-0 flex-col overflow-hidden'
          data-empty={!messages.length}
        >
          {(unavailable || warn) && (
            <div className='cx-play-notice' role='status'>
              <CircleAlert aria-hidden='true' size={17} />
              {unavailable ? (
                <>
                  <span>{issue}</span>
                  <Button
                    type='button'
                    size='sm'
                    variant='ghost'
                    onClick={switchToDefault ?? retry}
                  >
                    {!switchToDefault && <RefreshCw aria-hidden='true' />}
                    {switchToDefault
                      ? t('Switch to default group')
                      : t('Retry')}
                  </Button>
                </>
              ) : (
                <>
                  <span>
                    {t(
                      'This model is unavailable for chat in this group. Check the selected model before sending.'
                    )}
                  </span>
                  {warn && (
                    <a href={modelGuideURL(warn)}>{t('Model documentation')}</a>
                  )}
                </>
              )}
            </div>
          )}
          <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>
            <PlaygroundChat
              activeModel={activeId}
              messages={messages}
              isLoadingMessages={isLoadingMessages}
              onRegenerateMessage={
                ready && !blocked ? handleRegenerateMessage : undefined
              }
              onEditMessage={handleEditMessage}
              onDeleteMessage={handleDeleteMessage}
              onSelectPrompt={(prompt) => draftRef.current?.insert(prompt)}
              isGenerating={isGenerating}
              editingKey={editingMessageKey}
              onCancelEdit={handleEditOpenChange}
              onSaveEdit={(newContent) => applyEdit(newContent, false)}
              onSaveEditAndSubmit={
                ready && !blocked
                  ? (newContent) => applyEdit(newContent, true)
                  : undefined
              }
            />
          </div>

          <div className='cx-play-dock mx-auto w-full max-w-4xl shrink-0'>
            {catalog.error ? (
              <div className='cx-play-notice' role='alert'>
                {t('Could not load model prices.')}
                <Button
                  size='sm'
                  variant='ghost'
                  onClick={() => void catalog.refetch()}
                >
                  {t('Retry')}
                </Button>
              </div>
            ) : (
              ready &&
              required && (
                <div className='mb-2 flex flex-wrap items-center gap-2'>
                  <ChannelChoice
                    allowAuto
                    offers={choices}
                    value={channelID}
                    disabled={isGenerating}
                    onChange={(id) =>
                      setSelected(
                        id > 0
                          ? {
                              model: config.model,
                              group: config.group,
                              accountGroup: catalog.pricingGroup,
                              id,
                            }
                          : undefined
                      )
                    }
                  />
                  {!channelID && (
                    <small className='text-muted-foreground' role='status'>
                      {t(
                        'Automatically matches an available passage, or pick a specific passage above.'
                      )}
                    </small>
                  )}
                </div>
              )
            )}
            <PlaygroundInput
              submissionBlocked={blocked}
              draftRef={draftRef}
              config={config}
              disabled={isGenerating}
              groups={groups}
              groupValue={config.group}
              isGenerating={isGenerating}
              isModelLoading={isLoadingModels || isLoadingMessages}
              modelValue={activeId}
              models={models}
              onGroupChange={(value) => updateConfig('group', value)}
              onConfigChange={updateConfig}
              onClearMessages={handleClearMessages}
              onModelChange={(value) => updateConfig('model', value)}
              onParameterEnabledChange={updateParameterEnabled}
              onStop={stopGeneration}
              onSubmit={handleSendMessage}
              parameterEnabled={parameterEnabled}
              hasMessages={messages.length > 0}
            />
          </div>
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
