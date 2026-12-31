import { ArrowRight, ChevronRight, Layers3 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import { ChannelChoice } from '@/features/pricing/components/channel-choice'
import { useAPIOrigin } from '@/hooks/use-api-origin'
import { getLobeIcon } from '@/lib/lobe-icon'
import { modelGuideURL, modelPricingURL } from '@/lib/site-pages'

import type { SdkName } from './examples'
import { mediaFormat } from './formats'
import { ExampleHeader } from './guide'
import type { Inventory } from './index'
import { ResolutionPicker } from './media-formats'
import {
  channelCapabilityNotes,
  publishedModels,
  modelAPIs,
  modelFlow,
  modelOperationExample,
  modelOperations,
  referenceURL,
  selectionURL,
  type GuideModel,
  type ModelAPI,
  type ModelOperationKey,
} from './model-guides'
import { Syntax } from './syntax'

import './model-document.css'

export function DirectoryStatus({
  inventory,
  id,
}: {
  inventory: Inventory
  id?: string
}) {
  const redirect = encodeURIComponent(id ? modelGuideURL(id) : '/guide/models')
  if (!inventory.enabled) {
    return (
      <p>
        本站未公开模型列表。请使用项目密钥
        <a href='/guide/list-models'>查询可用模型</a>。
      </p>
    )
  }
  if (inventory.blocked) {
    return (
      <p>
        请先<a href={`/sign-in?redirect=${redirect}`}>登录</a>
        查看当前分组的模型。
      </p>
    )
  }
  if (inventory.loading) return <p role='status'>正在获取模型信息…</p>
  if (inventory.error) {
    return (
      <p role='alert'>
        模型信息获取失败。
        <Button type='button' variant='link' onClick={inventory.retry}>
          重新加载
        </Button>
      </p>
    )
  }
  return (
    <p role='status'>
      当前分组未提供此模型。<a href='/guide/models'>查看其他模型</a>
      或使用项目密钥<a href='/guide/list-models'>查询可用模型</a>。
    </p>
  )
}

export function ModelDocument({
  id,
  inventory,
  fragment,
}: {
  id: string
  inventory: Inventory
  fragment: string
}) {
  const models = publishedModels(inventory)
  const current = models.find((entry) => entry.id === id)
  if (!current) return <DirectoryStatus id={id} inventory={inventory} />
  return (
    <ModelReference
      key={id}
      current={current}
      models={models}
      endpointMap={inventory.endpointMap}
      apis={modelAPIs(current, inventory.endpointMap)}
      fragment={fragment}
    />
  )
}

function ModelReference({
  current,
  models,
  apis,
  fragment,
  endpointMap,
}: {
  endpointMap: Inventory['endpointMap']
  current: GuideModel
  models: GuideModel[]
  apis: ModelAPI[]
  fragment: string
}) {
  const { id } = current
  const { t } = useTranslation()
  const spec = mediaFormat(id)
  const origin = useAPIOrigin()
  const [sdk, setSdk] = useState<SdkName>('cURL')
  const [selection, setSelection] = useState(
    () => new URLSearchParams(window.location.search)
  )
  const api = apis.find((item) => item.slug === selection.get('api')) ?? apis[0]
  const media =
    api &&
    [
      'dashscope-video',
      'dashscope-image',
      'dashscope-image-async',
      'ark-video',
      'minimax-video-v2',
      'minimax-video-v1',
      'responses',
      'videos',
      'images',
      'image-edits',
    ].includes(api.slug)
      ? spec
      : undefined
  const level =
    media?.levels.find((l) => l === selection.get('resolution')) ??
    media?.defaultResolution
  function selectedURL(operation?: ModelAPI, resolution?: string) {
    const url = new URL(
      selectionURL(current, apis, operation, resolution),
      window.location.origin
    )
    url.hash = fragment
    return url
  }
  function choose(operation: ModelAPI, resolution?: string) {
    const url = selectedURL(operation, resolution)
    window.history.replaceState(window.history.state, '', url)
    setSelection(url.searchParams)
  }
  const share = selectedURL(api, level)
  const pricing = modelPricingURL(id, level)
  const subtitle = [current.brand, current.active.tags].filter(Boolean)
  return (
    <>
      <div className='cx-doc-trail'>
        <a href='/guide'>文档</a>
        <ChevronRight size={13} />
        <a href='/guide/models'>按模型查 API</a>
        <CopyButton
          value={share.href}
          tooltip='复制页面链接'
          className='cx-doc-link'
          iconClassName='size-3.5'
        >
          复制链接
        </CopyButton>
      </div>
      <div className='cx-model-doc-intro'>
        <div className='cx-mg-icon'>
          {getLobeIcon(current.logo, 32) || <Layers3 size={26} />}
        </div>
        <div>
          <h1>{id}</h1>
          <div className='cx-mg-provider'>
            {subtitle.map((text) => (
              <span key={text}>{text}</span>
            ))}
            <CopyButton
              value={id}
              tooltip='复制模型 ID'
              size='sm'
              className='cx-copy'
              iconClassName='size-3.5'
            >
              复制模型 ID
            </CopyButton>
            <a href={pricing}>
              详情与定价
              <ArrowRight size={14} />
            </a>
          </div>
        </div>
        {models.length > 1 && (
          <ComboboxInput
            aria-label={t('Select model')}
            placeholder={t('Select model')}
            emptyText={t('No matching models.')}
            className='cx-mg-switch'
            popupClassName='cx-mg-switch-options'
            options={models.map((m) => ({
              value: m.id,
              label: m.id,
              description: m.brand,
            }))}
            onValueChange={(value) => {
              if (value !== id && models.some((m) => m.id === value)) {
                window.location.assign(modelGuideURL(value))
              }
            }}
          />
        )}
      </div>
      {api ? (
        <Instructions
          key={api.slug}
          endpointMap={endpointMap}
          current={current}
          apis={apis}
          api={api}
          level={level}
          choose={choose}
          origin={origin}
          sdk={sdk}
          setSdk={setSdk}
        />
      ) : (
        <p>
          该型号暂未匹配到公开接口文档。请使用项目密钥
          <a href='/guide/list-models'>查询可用模型</a>，核对接口类型后再接入。
        </p>
      )}
    </>
  )
}

type RequestOptions = {
  endpointMap: Inventory['endpointMap']
  current: GuideModel
  apis: ModelAPI[]
  api: ModelAPI
  level?: string
  choose: (api: ModelAPI, level?: string) => void
  origin: string
  sdk: SdkName
  setSdk: (lang: SdkName) => void
}

function Instructions(props: RequestOptions) {
  const { t } = useTranslation()
  const { id } = props.current
  const spec = props.level ? mediaFormat(id) : undefined
  const { summary, params, links } = modelFlow(
    props.current,
    props.api,
    props.level
  )
  const [channel, setChannel] = useState<number>()
  const [actionKey, setActionKey] = useState<ModelOperationKey>('submit')
  const operations = modelOperations(props.current, props.api)
  const activeAction =
    operations.find((item) => item.key === actionKey) ?? operations[0]
  const isSubmit = activeAction.key === 'submit'
  const offers = props.current.active.channels ?? []
  const required = offers.some((o) => o.configured)
  const choices = offers.filter((o) =>
    modelAPIs(
      { ...props.current, active: o.price },
      props.endpointMap
    ).includes(props.api)
  )
  const selected = choices.find((o) => o.channel_id === channel)
  const code = modelOperationExample(
    props.sdk,
    props.origin,
    props.current,
    props.api,
    activeAction,
    props.level,
    selected?.channel_id
  )
  const path = activeAction.displayPath
  const formats =
    id.toLowerCase() === 'happywan-prime' && props.level === '4K'
      ? ['MP4']
      : spec?.formats
  const chapter = referenceURL(id, props.api, props.level)
  const requestLink = `${chapter}#request`
  return (
    <>
      <section className='cx-mg-call' id='endpoints'>
        <h2>可用接口</h2>
        {props.apis.length > 1 && (
          <div className='cx-mg-operations' role='group' aria-label='选择接口'>
            {props.apis.map((option) => (
              <Button
                key={option.slug}
                type='button'
                variant='ghost'
                aria-pressed={props.api === option}
                onClick={() => props.choose(option, props.level)}
              >
                <span>{option.title}</span>
                <code>{option.path}</code>
              </Button>
            ))}
          </div>
        )}
        <div className='cx-doc-endpoint' aria-live='polite'>
          <span data-method={activeAction.method}>{activeAction.method}</span>
          <code>{props.origin + path}</code>
          {props.origin ? (
            <CopyButton
              className='cx-copy'
              tooltip='复制完整接口地址'
              value={props.origin + path}
              iconClassName='size-4'
            />
          ) : (
            <small>尚未配置 HTTPS 地址</small>
          )}
        </div>
        {spec && (
          <div className='cx-mg-presets'>
            <ResolutionPicker
              id={id}
              resolution={props.level}
              onSelect={(nextLevel) => props.choose(props.api, nextLevel)}
            />
            <span>
              {formats?.join(' / ')} ·{' '}
              {spec.seconds
                ? `${spec.seconds.join('–')} 秒`
                : `1–${spec.maxOutputs} 张`}
            </span>
          </div>
        )}
        <div className='cx-doc-links'>
          <a href={chapter}>
            {props.api.title}文档
            <ArrowRight size={14} />
          </a>
          <a href={`${chapter}#fields`}>请求参数</a>
          <a href={`${chapter}#response`}>响应字段</a>
          <a href='/guide/authentication'>鉴权配置</a>
        </div>
      </section>
      <section id='request'>
        <h2>调用示例</h2>
        {operations.length > 1 && (
          <div
            className='cx-mg-filters'
            role='group'
            aria-label={t('API operations')}
          >
            {operations.map((item) => (
              <Button
                key={item.key}
                type='button'
                variant='ghost'
                size='sm'
                aria-pressed={item === activeAction}
                onClick={() => setActionKey(item.key)}
              >
                {item.zhLabel}
              </Button>
            ))}
          </div>
        )}
        {isSubmit && required && choices.length > 0 && (
          <ChannelChoice
            offers={choices}
            value={selected?.channel_id}
            onChange={setChannel}
          />
        )}
        {isSubmit && required && !selected && (
          <p>
            推荐在 <a href='/keys'>API Keys</a>{' '}
            创建密钥时直接绑定目标通道，业务代码即可免传{' '}
            <code>X-CXY-Channel-ID</code> 使用标准模型 ID
            调用；不绑定单通道时网关按请求规格自动匹配可用通道并按
            <a href={modelPricingURL(id, props.level)}>当前用户组实付价</a>
            结算。如需在单次调试请求中临时指定通道，也可在上方选择通道。
          </p>
        )}
        {isSubmit && selected && (
          <p>
            可前往{' '}
            <a href={`/keys?create=1&channel_id=${selected.channel_id}`}>
              创建并绑定通道 #{selected.channel_id} 的 API Key
            </a>
            （绑定后代码无需携带 <code>X-CXY-Channel-ID</code>
            ），或直接运行下方附带请求头的单次调试示例。
          </p>
        )}
        {code ? (
          <>
            {isSubmit ? (
              <p>
                先在服务端配置 <a href='/keys'>OPENAI_API_KEY</a>。执行示例将按
                <a href={modelPricingURL(id, props.level)}>当前模型价格</a>
                计费。
              </p>
            ) : (
              <p>
                先在服务端配置 <a href='/keys'>OPENAI_API_KEY</a>
                。查询接口仅读取任务状态或模型信息，不产生计费。
              </p>
            )}
            <div className='cx-doc-code cx-mg-code'>
              <ExampleHeader
                sdk={props.sdk}
                setSdk={props.setSdk}
                code={code}
                origin={props.origin}
                copyLabel='复制代码'
              />
              <Syntax code={code} />
            </div>
            {props.sdk === 'Python' && (
              <p>
                使用前安装依赖 <code>python -m pip install requests</code>。
              </p>
            )}
            {props.sdk === 'Node.js' && (
              <p>
                将代码保存为 <code>request.mjs</code>，在支持 fetch 的 Node.js
                环境中运行。
              </p>
            )}
            {isSubmit && props.api.slug === 'image-edits' && (
              <p>请将 image 替换为自己的 HTTPS 图片地址。</p>
            )}
          </>
        ) : (
          <p>
            <a href={requestLink}>查看{props.api.title}请求示例</a>
            ，将型号替换为本页完整模型 ID。
          </p>
        )}
      </section>
      {channelCapabilityNotes(id).length > 0 && (
        <section id='channel-notes'>
          <h2>通道能力与参数差异</h2>
          <div
            className='cx-doc-scroll cx-mg-fields'
            role='region'
            aria-label='通道能力与参数差异'
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {['通道', '支持规格与限制', 'API Key 绑定与调用建议'].map(
                    (h) => (
                      <th key={h} scope='col'>
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {channelCapabilityNotes(id).map((note) => (
                  <tr key={note.channel}>
                    <td data-label='通道'>{note.channel}</td>
                    <td data-label='支持规格与限制'>{note.capability}</td>
                    <td data-label='API Key 绑定与调用建议'>
                      {note.recommendation}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section id='parameters'>
        <h2>常用参数</h2>
        {params.length > 0 && (
          <div
            className='cx-doc-scroll cx-mg-fields'
            role='region'
            aria-label='常用参数'
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  {['字段', '类型', '必填', '本模型的用法'].map((h) => (
                    <th key={h} scope='col'>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {params.map(([key, type, required, detail]) => (
                  <tr key={key}>
                    <td data-label='字段'>
                      <a href={`${chapter}#fields-${key}`}>{key}</a>
                    </td>
                    <td data-label='类型'>{type}</td>
                    <td data-label='必填'>{required}</td>
                    <td data-label='本模型的用法'>{detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className='cx-doc-links'>
          <a href={`${chapter}#fields`}>
            查看全部字段与取值
            <ArrowRight size={14} />
          </a>
        </div>
      </section>
      <section id='results'>
        <h2>获取结果</h2>
        <p>{summary}</p>
        <div className='cx-doc-apis'>
          {links.map((link) => (
            <a
              key={link.slug + link.fragment}
              href={`${referenceURL(id, props.api, props.level, link.slug)}${link.fragment ? `#${link.fragment}` : ''}`}
            >
              {link.path && link.slug !== props.api.slug && (
                <>
                  <span data-method={link.method}>{link.method}</span>
                  <code>{link.path}</code>
                </>
              )}
              <strong>{link.title}</strong>
              <ChevronRight size={15} />
            </a>
          ))}
        </div>
        <div className='cx-doc-links'>
          <a href={`${chapter}#troubleshoot`}>常见错误</a>
          <a href='/guide/limits'>限流与重试</a>
          <a href='/guide/list-models'>核对密钥权限</a>
        </div>
      </section>
    </>
  )
}
