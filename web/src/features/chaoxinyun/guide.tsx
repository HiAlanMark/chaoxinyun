import {
  ArrowRight,
  BookOpen,
  KeyRound,
  MessageSquareText,
  Terminal,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { useAPIOrigin } from '@/hooks/use-api-origin'

import type { CatalogEntry } from './catalog'
import { exampleFor, sdkNames, type SdkName } from './examples'
import { Syntax } from './syntax'

export function Endpoint() {
  const { t } = useTranslation()
  const origin = useAPIOrigin()
  const base = `${origin}/v1`
  return (
    <div className='cx-endpoint'>
      <span>Base URL</span>
      <code>{base}</code>
      {origin ? (
        <CopyButton
          value={base}
          tooltip={t('Copy API address')}
          className='cx-copy'
          iconClassName='size-4'
        />
      ) : (
        <small>{t('HTTPS address not configured')}</small>
      )}
    </div>
  )
}

export function ExampleHeader({
  sdk,
  setSdk,
  code,
  origin,
  copyLabel,
}: {
  sdk: SdkName
  setSdk: (lang: SdkName) => void
  code: string
  origin: string
  copyLabel?: string
}) {
  const { t } = useTranslation()
  return (
    <div className='cx-code-head'>
      <div className='cx-languages'>
        {sdkNames.map((lang) => (
          <Button
            variant='ghost'
            size='sm'
            type='button'
            key={lang}
            aria-pressed={sdk === lang}
            onClick={() => setSdk(lang)}
          >
            {lang}
          </Button>
        ))}
      </div>
      {origin ? (
        <CopyButton
          value={code}
          tooltip={copyLabel ?? t('Copy code')}
          className='cx-copy'
          iconClassName='size-4'
        />
      ) : (
        <small>{t('HTTPS address not configured')}</small>
      )}
    </div>
  )
}

export function Example({ entries }: { entries: CatalogEntry[] }) {
  const { t } = useTranslation()
  const [sdk, setSdk] = useState<SdkName>('cURL')
  const [selection, setSelection] = useState('')
  const available = entries.filter(
    (item) => item.active && item.kind === 'chat'
  )
  const model =
    available.find((e) => e.id === selection)?.id || available[0]?.id
  const origin = useAPIOrigin()
  const code = exampleFor(
    sdk,
    `${origin}/v1`,
    model || 'YOUR_CHAT_MODEL',
    t('Hello, please introduce yourself in one sentence.')
  )
  const commands: Record<SdkName, string> = {
    cURL: t('Use a Bash terminal with curl installed.'),
    Python: 'python -m pip install openai',
    'Node.js': 'npm install openai',
    PowerShell: t('Use Windows PowerShell or PowerShell 7.'),
  }
  return (
    <div className='cx-example'>
      <ExampleHeader sdk={sdk} setSdk={setSdk} code={code} origin={origin} />
      <div className='cx-code-config'>
        {model ? (
          <label>
            {t('Model')}
            <CloudSelect
              label={t('Model')}
              value={model}
              onChange={setSelection}
              options={available.flatMap((e) =>
                e.id ? [{ value: e.id, label: e.id }] : []
              )}
            />
          </label>
        ) : (
          <span>
            {t('Replace YOUR_CHAT_MODEL with a connected chat model ID.')}
          </span>
        )}
        <code>{commands[sdk]}</code>
      </div>
      <Syntax code={code} />
    </div>
  )
}

export function Quickstart({ entries }: { entries: CatalogEntry[] }) {
  const { t } = useTranslation()
  const steps = [
    {
      title: t('Create an API key'),
      icon: KeyRound,
      desc: t(
        'Save the key in the OPENAI_API_KEY environment variable on your server.'
      ),
      url: '/keys',
    },
    {
      title: t('Set the API address'),
      icon: Terminal,
      desc: t('Use the Base URL below with an OpenAI-compatible client.'),
      url: '/guide/authentication',
    },
    {
      title: t('Run the example'),
      icon: MessageSquareText,
      desc: t(
        'Select a chat model and a language, then run the code. Check usage logs for the result.'
      ),
      url: '/usage-logs/common',
    },
  ]
  return (
    <section className='cx-quick' id='quickstart'>
      <div className='cx-container'>
        <h2 className='cx-home-title'>
          {t('Three steps to your first API call')}
        </h2>
        <div className='cx-quick-grid'>
          <div className='cx-steps'>
            {steps.map(({ title, icon: Icon, desc, url }, index) => (
              <div key={title} className='cx-step'>
                <span>
                  <Icon size={22} strokeWidth={1.65} />
                </span>
                <div>
                  <h3>
                    <a href={url}>
                      {title}
                      <ArrowRight size={16} />
                    </a>
                  </h3>
                  <p>{desc}</p>
                  {index === 1 && <Endpoint />}
                </div>
              </div>
            ))}
            <a className='cx-read' href='/guide'>
              <BookOpen size={17} />
              {t('Read the docs')}
              <ArrowRight size={16} />
            </a>
          </div>
          <Example entries={entries} />
        </div>
      </div>
    </section>
  )
}
