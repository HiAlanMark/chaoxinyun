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
import { CircleCheck, ShieldCheck } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

type RequiredTextPart = {
  type: 'input' | 'static'
  text: string
  placeholder?: string
}

type NormalizedRequiredTextPart = RequiredTextPart & {
  inputIndex?: number
}

type RiskAcknowledgementDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  items?: string[]
  checklist?: string[]
  requiredText?: string
  allowFormattingDifferences?: boolean
  requiredTextParts?: RequiredTextPart[]
  inputPrompt?: string
  inputPlaceholder?: string
  mismatchHint?: string
  confirmText?: string
  cancelText?: string
  destructive?: boolean
  isLoading?: boolean
  onConfirm: () => void
  className?: string
}

function getRequiredTextRows(text: string) {
  return Math.max(1, Math.ceil([...text].length / 42))
}

// Preserve every word. For a Chinese statement, spaces, line wrapping and
// Chinese/ASCII commas and full stops do not change what the user affirmed.
function compareStatement(expected: string, actual: string, flexible: boolean) {
  const ignore = flexible && /\p{Script=Han}/u.test(expected)
  const characters = (value: string) =>
    [...value.trim()]
      .map((char, i) => ({
        char,
        position: i + 1,
      }))
      .filter(({ char }) => !ignore || !/[\s，。、,.]/u.test(char))
  const sample = characters(expected)
  const entered = characters(actual)
  const difference = entered.findIndex(
    ({ char }, i) => sample[i]?.char !== char
  )
  return {
    matched: difference < 0 && sample.length === entered.length,
    mismatch: difference >= 0,
    expected: sample[difference],
  }
}

export function RiskAcknowledgementDialog(
  props: RiskAcknowledgementDialogProps
) {
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <AlertDialog open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialogContent
        initialFocus={heading}
        className={cn(
          'flex max-h-[min(92dvh,50rem,var(--dialog-available-height,92dvh))] w-[calc(100vw-1.5rem)] !max-w-[44rem] flex-col gap-0 overflow-hidden !p-0 sm:w-[min(44rem,calc(100vw-3rem))]',
          props.className
        )}
      >
        <AlertDialogHeader className='shrink-0 place-items-start border-b px-4 py-4 text-left sm:px-6'>
          <AlertDialogTitle
            ref={heading}
            tabIndex={-1}
            className='flex items-center gap-2 outline-none'
          >
            <ShieldCheck
              aria-hidden='true'
              className='text-primary size-5 shrink-0'
            />
            {props.title}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AcknowledgementFields {...props} />
      </AlertDialogContent>
    </AlertDialog>
  )
}

// Keep the draft inside the popup so it is discarded when the dialog closes.
function AcknowledgementFields({
  description,
  items = [],
  checklist = [],
  requiredText = '',
  allowFormattingDifferences = false,
  requiredTextParts = [],
  inputPrompt,
  inputPlaceholder,
  mismatchHint,
  confirmText,
  cancelText,
  destructive = true,
  isLoading = false,
  onConfirm,
}: RiskAcknowledgementDialogProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const fieldId = useId()
  const [isComposing, setIsComposing] = useState(false)
  const [checkedItems, setCheckedItems] = useState<boolean[]>(() =>
    checklist.map(() => false)
  )
  const [typedText, setTypedText] = useState('')
  const [typedTextParts, setTypedTextParts] = useState<string[]>([])

  const normalizedRequiredTextParts = useMemo<
    NormalizedRequiredTextPart[]
  >(() => {
    return requiredTextParts.reduce<{
      parts: NormalizedRequiredTextPart[]
      inputIndex: number
    }>(
      (acc, part) => {
        if (part.type !== 'input') {
          return { ...acc, parts: [...acc.parts, part] }
        }
        return {
          parts: [...acc.parts, { ...part, inputIndex: acc.inputIndex }],
          inputIndex: acc.inputIndex + 1,
        }
      },
      { parts: [], inputIndex: 0 }
    ).parts
  }, [requiredTextParts])

  const requiredTextInputCount = useMemo(
    () =>
      normalizedRequiredTextParts.filter((part) => part.type === 'input')
        .length,
    [normalizedRequiredTextParts]
  )
  const hasSegmentedRequiredText = requiredTextInputCount > 0
  const requiredTextToDisplay = hasSegmentedRequiredText
    ? normalizedRequiredTextParts.map((part) => part.text).join('')
    : requiredText

  const comparison = compareStatement(
    requiredText,
    typedText,
    allowFormattingDifferences
  )
  const showDifference = !isComposing && comparison.mismatch
  function feedback() {
    if (!typedText.trim() || isComposing) return null
    if (comparison.matched) return t('Statement matches.')
    if (!comparison.mismatch) return t('Complete the statement to continue.')
    if (!comparison.expected) return t('Remove the extra text at the end.')
    return t('Check character {{position}}. Expected “{{character}}”.', {
      position: formatNumber(comparison.expected.position, locale),
      character: comparison.expected.char,
    })
  }

  const allChecked = useMemo(() => {
    if (checklist.length === 0) return true
    return (
      checkedItems.length === checklist.length &&
      checkedItems.every((checked) => checked)
    )
  }, [checkedItems, checklist.length])

  const typedMatched = hasSegmentedRequiredText
    ? normalizedRequiredTextParts.every((part) => {
        if (part.type === 'static') return true
        return typedTextParts[part.inputIndex ?? 0]?.trim() === part.text.trim()
      })
    : !requiredText || (comparison.matched && !isComposing)
  const hasTypedRequiredText = typedTextParts.some((part) => part.trim() !== '')

  const canConfirm = allChecked && typedMatched && !isLoading

  const handleChecklistChange = (index: number, checked: boolean) => {
    setCheckedItems((previous) => {
      const next = [...previous]
      next[index] = checked
      return next
    })
  }

  const handleTextPartChange = (index: number, value: string) => {
    setTypedTextParts((previous) => {
      const next = [...previous]
      next[index] = value
      return next
    })
  }

  return (
    <>
      <div className='flex min-h-0 flex-auto flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 [overflow-wrap:anywhere] sm:px-6'>
        {description ? (
          <AlertDialogDescription
            render={<div />}
            className='text-left leading-6'
          >
            {description}
          </AlertDialogDescription>
        ) : null}
        {items.length > 0 ? (
          <ol className='text-foreground marker:text-muted-foreground flex shrink-0 list-decimal flex-col gap-2 pl-5 text-sm leading-6'>
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ol>
        ) : null}

        {checklist.length > 0 ? (
          <div className='border-border/70 bg-muted/30 space-y-3 rounded-lg border p-3 sm:p-4'>
            {checklist.map((item, index) => {
              const id = `risk-acknowledgement-${index}`
              return (
                <div key={item} className='flex items-start gap-3'>
                  <Checkbox
                    id={id}
                    checked={checkedItems[index] ?? false}
                    onCheckedChange={(checked) =>
                      handleChecklistChange(index, checked === true)
                    }
                    className='mt-0.5'
                  />
                  <Label
                    htmlFor={id}
                    className='text-muted-foreground text-sm leading-5 font-normal'
                  >
                    {item}
                  </Label>
                </div>
              )
            })}
          </div>
        ) : null}

        {hasSegmentedRequiredText ? (
          <div className='border-destructive/30 bg-destructive/5 space-y-3 rounded-lg border p-3 sm:p-4'>
            <Label className='text-sm font-medium'>
              {inputPrompt ?? t('Please type the following text to confirm:')}
            </Label>
            <div className='bg-background border-border rounded-md border px-3 py-2 font-mono text-sm leading-6 break-words whitespace-pre-wrap'>
              {requiredTextToDisplay}
            </div>
            <div className='flex flex-col gap-2'>
              {normalizedRequiredTextParts.map((part, index) =>
                part.type === 'static' ? (
                  <span
                    // oxlint-disable-next-line react/no-array-index-key -- Punctuation can repeat in the fixed sentence order.
                    key={`static-${index}`}
                    className='text-muted-foreground bg-background/70 border-border w-fit rounded-md border px-2 py-1.5 font-mono text-sm select-none'
                  >
                    {part.text}
                  </span>
                ) : (
                  <Textarea
                    key={`input-${part.inputIndex}`}
                    value={typedTextParts[part.inputIndex ?? 0] ?? ''}
                    onChange={(event) =>
                      handleTextPartChange(
                        part.inputIndex ?? 0,
                        event.currentTarget.value
                      )
                    }
                    onCompositionEnd={(event) =>
                      handleTextPartChange(
                        part.inputIndex ?? 0,
                        event.currentTarget.value
                      )
                    }
                    onBlur={(event) =>
                      handleTextPartChange(
                        part.inputIndex ?? 0,
                        event.currentTarget.value
                      )
                    }
                    placeholder={
                      part.placeholder ??
                      part.text ??
                      inputPlaceholder ??
                      t('Type the confirmation text here')
                    }
                    rows={getRequiredTextRows(part.text)}
                    wrap='soft'
                    aria-invalid={hasTypedRequiredText && !typedMatched}
                    className='min-h-10 resize-none overflow-hidden font-mono text-sm leading-6'
                  />
                )
              )}
            </div>
            {hasTypedRequiredText && !typedMatched ? (
              <p className='text-destructive text-xs'>
                {mismatchHint ??
                  t('The entered text does not match the required text.')}
              </p>
            ) : null}
          </div>
        ) : null}
        {!hasSegmentedRequiredText && requiredText && (
          <FieldGroup className='shrink-0 border-t pt-3'>
            <Field data-invalid={showDifference || undefined}>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <FieldLabel htmlFor={fieldId} className='text-foreground'>
                  {inputPrompt ?? t('Confirmation statement')}
                </FieldLabel>
                <CopyButton
                  value={requiredText}
                  size='sm'
                  variant='ghost'
                  aria-label={t('Copy statement')}
                  className='text-primary'
                >
                  {t('Copy statement')}
                </CopyButton>
              </div>
              <p
                id={`${fieldId}-sample`}
                className='bg-primary/5 text-foreground border-primary/15 rounded-lg border px-3 py-2 text-sm leading-6 whitespace-pre-wrap select-all'
              >
                {requiredText}
              </p>
              <Textarea
                id={fieldId}
                value={typedText}
                onChange={(event) => setTypedText(event.currentTarget.value)}
                onCompositionStart={() => setIsComposing(true)}
                onCompositionEnd={(event) => {
                  setTypedText(event.currentTarget.value)
                  setIsComposing(false)
                }}
                onBlur={(event) => {
                  setTypedText(event.currentTarget.value)
                  setIsComposing(false)
                }}
                placeholder={
                  inputPlaceholder ??
                  t('Type or paste the entire statement above.')
                }
                rows={Math.max(2, getRequiredTextRows(requiredText))}
                autoComplete='off'
                spellCheck={false}
                disabled={isLoading}
                wrap='soft'
                aria-describedby={`${fieldId}-sample ${fieldId}-status`}
                aria-invalid={showDifference}
                className='text-foreground min-h-20 resize-y overflow-y-auto leading-6'
              />
              <p
                role='status'
                id={`${fieldId}-status`}
                className={cn(
                  'text-muted-foreground flex min-h-5 items-center gap-1.5 text-sm',
                  showDifference && 'text-destructive',
                  typedMatched && 'text-success'
                )}
              >
                {typedMatched && (
                  <CircleCheck aria-hidden='true' className='size-4 shrink-0' />
                )}
                {feedback()}
              </p>
            </Field>
          </FieldGroup>
        )}
      </div>

      <AlertDialogFooter className='mx-0 mb-0 shrink-0 flex-row justify-end rounded-b-xl border-t px-4 py-3 sm:px-6'>
        <AlertDialogCancel disabled={isLoading}>
          {cancelText ?? t('Cancel')}
        </AlertDialogCancel>
        <Button
          type='button'
          variant={destructive ? 'destructive' : 'default'}
          disabled={!canConfirm}
          onClick={onConfirm}
        >
          {confirmText ?? t('Confirm')}
        </Button>
      </AlertDialogFooter>
    </>
  )
}
