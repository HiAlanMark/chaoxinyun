import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { describe, expect, test, vi } from 'vitest'

import { DEFAULT_CONFIG, DEFAULT_PARAMETER_ENABLED } from '../../../constants'
import { PlaygroundEmptyState } from '../../chat/playground-empty-state'
import { PlaygroundInput, type PlaygroundDraft } from '../playground-input'

const defaults = {
  config: DEFAULT_CONFIG,
  parameterEnabled: DEFAULT_PARAMETER_ENABLED,
  groupValue: 'default',
  groups: [{ label: 'default', value: 'default', ratio: 1 }],
  modelValue: 'm1',
  models: [{ label: 'Model one', value: 'm1' }],
  onConfigChange: vi.fn(),
  onParameterEnabledChange: vi.fn(),
  onGroupChange: vi.fn(),
  onModelChange: vi.fn(),
}
function composer(overrides = {}) {
  const onSubmit = vi.fn()
  const draftRef = createRef<PlaygroundDraft>()
  render(
    <PlaygroundInput
      {...defaults}
      {...overrides}
      onSubmit={onSubmit}
      draftRef={draftRef}
    />
  )
  return {
    onSubmit,
    draftRef,
    input: screen.getByRole('textbox') as HTMLTextAreaElement,
  }
}

describe('playground composer', () => {
  test('streaming can be disabled without submitting a request', async () => {
    const onConfigChange = vi.fn()
    const { onSubmit } = composer({ onConfigChange })
    fireEvent.click(screen.getByRole('button', { name: 'Parameters' }))
    const stream = await screen.findByRole('switch', { name: 'Streaming' })
    expect(stream).toBeChecked()
    fireEvent.click(stream)
    expect(onConfigChange).toHaveBeenCalledWith('stream', false)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  test('Enter sends visible text once, then clears the draft', () => {
    const { onSubmit, input } = composer()
    expect(screen.getAllByRole('combobox')).toHaveLength(1)
    expect(screen.getByRole('combobox')).toHaveTextContent('Default group')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    fireEvent.change(input, { target: { value: '你好' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith('你好')
    expect(input.value).toBe('')
  })
  test.each([{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }])(
    'composing Chinese or Shift+Enter leaves the draft untouched %o',
    (extra) => {
      const { onSubmit, input } = composer()
      fireEvent.change(input, { target: { value: '你好' } })
      fireEvent.keyDown(input, { key: 'Enter', ...extra })
      expect(onSubmit).not.toHaveBeenCalled()
      expect(input.value).toBe('你好')
    }
  )
  test.each([
    { isModelLoading: true },
    { groupValue: 'missing' },
    { modelValue: 'missing' },
    { disabled: true },
    { isGenerating: true },
    { groups: [] },
    { models: [] },
  ])('unavailable selections cannot post by key or submit %o', (opts) => {
    const { onSubmit, input } = composer(opts)
    fireEvent.change(input, { target: { value: 'test' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    const form = input.closest('form')
    if (!form) throw new Error('Missing form')
    fireEvent.submit(form)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(input.value).toBe('test')
  })
  test('inserting a starter preserves existing text and waits for review', () => {
    const { onSubmit, input, draftRef } = composer()
    fireEvent.change(input, { target: { value: 'Draft' } })
    render(
      <PlaygroundEmptyState
        onSelectPrompt={(p) => draftRef.current?.insert(p)}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: /Summarize text/ }))
    expect(input.value).toContain('Draft\n\n')
    expect(input.value.length).toBeGreaterThan(28)
    expect(input).toHaveFocus()
    expect(onSubmit).not.toHaveBeenCalled()
  })
  test('local Markdown is previewed, never submitted on selection', async () => {
    const { onSubmit, input } = composer()
    const file = new File(['Title\nBody'], 'notes.md', {
      type: 'text/markdown',
    })
    const uploader = screen.getByLabelText('Import a text file')
    await act(async () => {
      fireEvent.change(uploader, { target: { files: [file] } })
    })
    await waitFor(() => expect(input.value).toContain('Title\nBody'))
    expect(onSubmit).not.toHaveBeenCalled()
  })
  test.each([
    new File(['x'], 'private.exe'),
    new File(['x'.repeat(32769)], 'large.txt'),
  ])('unsupported or large attachments leave the draft untouched', (file) => {
    const { input, onSubmit } = composer()
    fireEvent.change(input, { target: { value: 'original' } })
    fireEvent.change(screen.getByLabelText('Import a text file'), {
      target: { files: [file] },
    })
    expect(input.value).toBe('original')
    expect(onSubmit).not.toHaveBeenCalled()
  })
  test('Stop remains available while generating and never submits the form', () => {
    const onStop = vi.fn()
    const { onSubmit } = composer({
      disabled: true,
      isGenerating: true,
      onStop,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(onStop).toHaveBeenCalledOnce()
    expect(onSubmit).not.toHaveBeenCalled()
  })
})
