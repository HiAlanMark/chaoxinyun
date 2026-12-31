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
import { ArrowUpRight, ScrollText, Sigma } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BundledLanguage } from 'shiki'

import {
  CodeBlock,
  CodeBlockCopyButton,
} from '@/components/ai-elements/code-block'
import { CopyButton } from '@/components/copy-button'
import {
  StaticDataTable,
  staticDataTableClassNames as tableStyles,
} from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { catalog } from '@/features/chaoxinyun/catalog'
import { mediaFormat } from '@/features/chaoxinyun/formats'
import {
  guideModels,
  modelAPIs,
  modelFlow,
  modelOperationExample,
  modelOperations,
  referenceURL,
  type ModelOperationKey,
} from '@/features/chaoxinyun/model-guides'
import { useAPIOrigin } from '@/hooks/use-api-origin'
import { modelGuideURL } from '@/lib/site-pages'

import type { PricingModel, PricingData } from '../types'

type Lang = 'curl' | 'python' | 'typescript' | 'javascript' | 'powershell'

const languages: Record<
  Lang,
  { title: string; syntax: BundledLanguage; sample: string }
> = {
  curl: { title: 'cURL', syntax: 'bash', sample: 'cURL' },
  python: { title: 'Python', syntax: 'python', sample: 'Python' },
  typescript: { title: 'TypeScript', syntax: 'typescript', sample: 'Node.js' },
  javascript: { title: 'JavaScript', syntax: 'javascript', sample: 'Node.js' },
  powershell: {
    title: 'PowerShell',
    syntax: 'powershell',
    sample: 'PowerShell',
  },
}

export type ModelApiProps = {
  channelID?: number
  resolution?: string
  model: PricingModel
  endpointMap: PricingData['supported_endpoint']
}

// Use exactly the same operations, payloads and parameters as the model
// handbook. An unknown endpoint must never receive a guessed request.
export function ModelDetailsApi(props: ModelApiProps) {
  const { t } = useTranslation()
  const origin = useAPIOrigin()
  const current = useMemo(
    () => guideModels(catalog([props.model]))[0],
    [props.model]
  )
  const apis = useMemo(
    () => (current ? modelAPIs(current, props.endpointMap) : []),
    [current, props.endpointMap]
  )
  const [operation, setOperation] = useState('')
  const [actionKey, setActionKey] = useState<ModelOperationKey>('submit')
  const [lang, setLang] = useState<Lang>('curl')
  const api = apis.find((a) => a.slug === operation) ?? apis[0]
  const actions = useMemo(
    () => (current && api ? modelOperations(current, api) : []),
    [current, api]
  )

  if (!current || !api || actions.length === 0) {
    return (
      <p className='text-muted-foreground flex items-center gap-3 text-sm'>
        {t('Information unavailable')}
        <a
          className='cx-textlink'
          href={current ? modelGuideURL(current.id) : '/guide/models'}
        >
          {t('API reference')}
        </a>
      </p>
    )
  }

  const activeAction =
    actions.find((item) => item.key === actionKey) ?? actions[0]
  const spec = mediaFormat(current.id)
  const level = spec?.levels.find((value) => value === props.resolution)
  const href = modelGuideURL(current.id, {
    api: apis.length === 1 && api.slug === 'chat' ? undefined : api.slug,
    resolution: level,
  })
  const chapter = referenceURL(current.id, api, level)
  const endpoint = origin + activeAction.displayPath
  const { params, summary, links } = modelFlow(current, api, level)
  const code = modelOperationExample(
    languages[lang].sample,
    origin,
    current,
    api,
    activeAction,
    level,
    props.channelID
  )

  return (
    <div className='cx-model-api min-w-0 space-y-5'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div
          className='flex min-w-0 flex-wrap items-center gap-2'
          role='group'
          aria-label={t('Endpoints')}
        >
          {apis.map((item) => (
            <Button
              type='button'
              variant={item === api ? 'secondary' : 'ghost'}
              size='sm'
              key={item.slug}
              aria-pressed={item === api}
              onClick={() => setOperation(item.slug)}
            >
              {item.title}
            </Button>
          ))}
        </div>
        <a className='cx-textlink' href={href}>
          {t('API reference')} <ArrowUpRight className='size-4' />
        </a>
      </div>
      {actions.length > 1 && (
        <div
          className='flex min-w-0 flex-wrap items-center gap-1.5'
          role='group'
          aria-label={t('API operations')}
        >
          {actions.map((item) => (
            <Button
              type='button'
              variant={item === activeAction ? 'secondary' : 'ghost'}
              size='xs'
              key={item.key}
              aria-pressed={item === activeAction}
              onClick={() => setActionKey(item.key)}
            >
              {t(item.labelKey)}
            </Button>
          ))}
        </div>
      )}
      <div
        className='bg-muted/50 flex items-center gap-3 rounded-lg px-4 py-3 text-sm'
        aria-live='polite'
      >
        <strong className='text-primary'>{activeAction.method}</strong>
        <code className='min-w-0 flex-1 break-all'>{endpoint}</code>
        {origin ? (
          <CopyButton value={endpoint} tooltip={t('Copy')} size='sm' />
        ) : (
          <small>{t('HTTPS address not configured')}</small>
        )}
      </div>
      {code && (
        <section className='min-w-0 space-y-3'>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <SectionTitle icon={ScrollText}>{t('Code samples')}</SectionTitle>
            <Tabs
              value={lang}
              onValueChange={(value) => setLang(value as Lang)}
              className='max-w-full overflow-x-auto'
            >
              <TabsList className='bg-muted/40 h-8 p-0.5'>
                {(Object.keys(languages) as Lang[]).map((key) => (
                  <TabsTrigger
                    key={key}
                    value={key}
                    className='h-7 px-2.5 text-xs'
                  >
                    {languages[key].title}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
          <CodeBlock code={code} language={languages[lang].syntax}>
            {origin && <CodeBlockCopyButton />}
          </CodeBlock>
          <div className='text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-2 text-sm'>
            {t(
              'Save the key in the OPENAI_API_KEY environment variable on your server.'
            )}
            <a className='cx-textlink' href='/guide/authentication'>
              {t('Authentication')}
            </a>
          </div>
        </section>
      )}
      {params.length > 0 && (
        <section className='space-y-3'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <SectionTitle icon={Sigma}>
              {t('Supported parameters')}
            </SectionTitle>
            <a className='cx-textlink' href={`${chapter}#fields`}>
              {t('Learn more')} <ArrowUpRight className='size-4' />
            </a>
          </div>
          <StaticDataTable
            className={tableStyles.sectionContainer}
            headerRowClassName={tableStyles.mutedHeaderRow}
            data={params}
            getRowKey={(row) => row[0]}
            columns={[
              {
                id: 'name',
                header: t('Parameter'),
                cell: ([name]) => (
                  <a
                    className='cx-textlink font-mono'
                    href={`${chapter}#fields-${name}`}
                  >
                    {name}
                  </a>
                ),
              },
              {
                id: 'type',
                header: t('Type'),
                cell: (row) => <code>{row[1]}</code>,
              },
              { id: 'required', header: t('Required'), cell: (row) => row[2] },
              {
                id: 'detail',
                header: t('Description'),
                cellClassName: 'whitespace-normal min-w-56',
                cell: (row) => row[3],
              },
            ]}
          />
        </section>
      )}
      <div className='space-y-2 text-sm leading-6'>
        <p>{summary}</p>
        <div className='flex flex-wrap gap-x-5 gap-y-2'>
          <a className='cx-textlink' href={`${chapter}#response`}>
            {t('Response')}
          </a>
          {links.map((link) => (
            <a
              key={link.slug + link.fragment}
              className='cx-textlink'
              href={
                referenceURL(current.id, api, level, link.slug) +
                (link.fragment ? `#${link.fragment}` : '')
              }
            >
              {link.title}
            </a>
          ))}
        </div>
      </div>
    </div>
  )
}

function SectionTitle(props: {
  children: React.ReactNode
  icon: React.ComponentType<{ className?: string }>
}) {
  const Icon = props.icon
  return (
    <h3 className='text-foreground flex items-center gap-1.5 text-sm font-semibold'>
      <Icon className='text-muted-foreground/70 size-3.5' />
      {props.children}
    </h3>
  )
}
