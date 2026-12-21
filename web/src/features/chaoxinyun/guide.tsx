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
