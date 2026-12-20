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
  BarChartIcon,
  CodeSquareIcon,
  GraduationCapIcon,
  ArrowUpRight,
  NotepadTextIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

type PlaygroundEmptyStateProps = {
  activeModel?: string
  onSelectPrompt: (prompt: string) => void
}

export function PlaygroundEmptyState({
  activeModel,
  onSelectPrompt,
}: PlaygroundEmptyStateProps) {
  const { t } = useTranslation()

  const starterPrompts = [
    {
      Icon: BarChartIcon,
      title: t('Analyze data'),
      hint: t('Compare conversion rates'),
      prompt: t(
        'A shop had 820 visitors and 41 orders last week. This week it had 960 visitors and 48 orders. Compare conversion rates and suggest one experiment.'
      ),
    },
    {
      Icon: NotepadTextIcon,
      title: t('Summarize text'),
      hint: t('Turn meeting notes into next steps'),
      prompt: t(
        'Extract the owner and deadline for each action. Zhou will finish the mockups by Wednesday. Li will review them on Thursday. The team will publish the page on Friday.'
      ),
    },
    {
      Icon: CodeSquareIcon,
      title: t('Write code'),
      hint: t('Create a Python example'),
      prompt: t(
        'Write a Python function that removes duplicates while preserving the order of a list. Include a short test.'
      ),
    },
    {
      Icon: GraduationCapIcon,
      title: t('Explain a concept'),
      hint: t('Understand streamed responses'),
      prompt: t(
        'Explain the difference between streaming and non-streaming API responses using a simple analogy. When should I choose each?'
      ),
    },
  ]
  return (
    <section className='cx-play-intro'>
      <div className='cx-play-symbol'>
        <img alt='' width={52} height={52} src='/cxy/mark.svg' />
      </div>
      <h1>{activeModel || t('Start a conversation')}</h1>
      <p>{t('Choose an example to edit, or write your own message below.')}</p>
      <div className='cx-play-examples'>
        {starterPrompts.map(({ Icon, title, hint, prompt }) => (
          <Button
            key={title}
            type='button'
            variant='outline'
            onClick={() => onSelectPrompt(prompt)}
          >
            <Icon aria-hidden='true' />
            <span>
              <strong>{title}</strong>
              <small>{hint}</small>
            </span>
            <ArrowUpRight aria-hidden='true' />
          </Button>
        ))}
      </div>
    </section>
  )
}
