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
import { useState, useRef, useImperativeHandle, type Ref } from 'react'
import { useTranslation } from 'react-i18next'

import { Textarea } from '@/components/ui/textarea'

import { getInputControlState } from '../../lib'
import type {
  ModelOption,
  GroupOption,
  ParameterEnabled,
  PlaygroundConfig,
} from '../../types'
import { PlaygroundInputControls } from './playground-input-controls'
import { PlaygroundInputTools } from './playground-input-tools'

export type PlaygroundDraft = { insert: (value: string) => void }
interface PlaygroundInputProps {
  draftRef: Ref<PlaygroundDraft>
  config: PlaygroundConfig
  onSubmit: (text: string) => void
  onStop?: () => void
  disabled?: boolean
  isGenerating?: boolean
  models: ModelOption[]
  modelValue: string
  onModelChange: (value: string) => void
  isModelLoading?: boolean
  groups: GroupOption[]
  groupValue: string
  onGroupChange: (value: string) => void
  hasMessages?: boolean
  onConfigChange: <K extends keyof PlaygroundConfig>(
    key: K,
    value: PlaygroundConfig[K]
  ) => void
  onClearMessages?: () => void
  onParameterEnabledChange: (
    key: keyof ParameterEnabled,
    value: boolean
  ) => void
  parameterEnabled: ParameterEnabled
}

export function PlaygroundInput({
  draftRef,
  config,
  onSubmit,
  onStop,
  disabled,
  isGenerating,
  models,
  modelValue,
  onModelChange,
  isModelLoading = false,
  groups,
  groupValue,
  onGroupChange,
  hasMessages = false,
  onConfigChange,
  onClearMessages,
  onParameterEnabledChange,
  parameterEnabled,
}: PlaygroundInputProps) {
  const { t } = useTranslation()
  const [text, setText] = useState('')

  const input = useRef<HTMLTextAreaElement>(null)
  const [importing, setImporting] = useState(false)
  const locked = Boolean(disabled || isGenerating || importing)
  const state = getInputControlState({
    disabled: locked,
    groups,
    groupValue,
    hasStopHandler: Boolean(onStop),
    isGenerating,
    isModelLoading,
    models,
    modelValue,
    text,
  })
  function insert(value: string) {
    if (disabled || isGenerating || !value.trim()) return
    setText((prev) => (prev.trim() ? `${prev}\n\n${value}` : value))
    input.current?.focus()
  }
  useImperativeHandle(draftRef, () => ({ insert }))
  const send = () => {
    if (!state.canSubmit) return
    onSubmit(text)
    setText('')
  }
  return (
    <div className='cx-play-compose'>
      <form
        className='cx-play-form'
        onSubmit={(event) => {
          event.preventDefault()
          send()
        }}
      >
        <Textarea
          ref={input}
          aria-label={t('Message to the model')}
          placeholder={t('Enter a message, Shift + Enter for a new line')}
          aria-keyshortcuts='Enter'
          autoComplete='off'
          autoCorrect='off'
          autoCapitalize='off'
          spellCheck={false}
          value={text}
          disabled={Boolean(disabled || isGenerating)}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229
            ) {
              return
            }
            event.preventDefault()
            if (!event.repeat) send()
          }}
        />
        <PlaygroundInputControls
          state={state}
          groups={groups}
          groupValue={groupValue}

          models={models}
          modelValue={modelValue}
          onGroupChange={onGroupChange}
          onModelChange={onModelChange}
          onStop={onStop}

          tools={
            <PlaygroundInputTools
              config={config}
              disabled={locked}
              onInsert={insert}
              onImporting={setImporting}
              hasMessages={hasMessages}
              onConfigChange={onConfigChange}
              onClearMessages={onClearMessages}
              onParameterEnabledChange={onParameterEnabledChange}
              parameterEnabled={parameterEnabled}
            />
          }
        />
      </form>
      <p className='cx-play-help' role='status'>
        {isModelLoading && t('Loading models...')}
        {!isModelLoading &&
          !models.length &&
          t('No models in this group. Check your access or switch groups.')}
        {!isModelLoading &&
          models.length > 0 &&
          t(
            'Requests use your account balance. Conversation history stays in this browser.'
          )}
      </p>
    </div>
  )
}
