import { useLocation } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  FileText,
  Hash,
  Layers3,
  List,
  MessagesSquare,
  PanelLeft,
  ReceiptText,
  Rocket,
  Search,
  X,
} from 'lucide-react'
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAPIOrigin } from '@/hooks/use-api-origin'
import { toIntlLocale } from '@/i18n/languages'
import { getLobeIcon } from '@/lib/lobe-icon'
import { guideModelID } from '@/lib/site-pages'

import { mediaFormat } from './formats'
import { Example, Endpoint } from './guide'
import {
  type Chapter,
  type Section,
  apiGroups,
  documentURL,
  grouped,
  handbook,
  matchURL,
  parameterID,
  searchHandbook,
} from './handbook'
import { Portal, type Inventory } from './index'
import { DirectoryStatus, ModelDocument } from './model-document'
import {
  guideModels,
  modelDestinations,
  modelChapter,
  publishedModels,
  modelAPIs,
  articleContext,
} from './model-guides'
import { OpenSourceNotice } from './navigation'
import { Syntax } from './syntax'

const shortcuts = [
  {
    icon: Rocket,
    href: '/guide/quickstart',
    title: '快速开始',
    body: '创建密钥，发送第一次请求',
  },
  {
    icon: Layers3,
    href: '/guide/models',
    title: '按模型查 API',
    body: '选择型号，查看接口与调用示例',
  },
  {
    icon: Code2,
    href: '/guide/api',
    title: 'API 参考',
    body: '查阅参数、示例与响应结构',
  },
  {
    icon: ReceiptText,
    href: '/guide/billing',
    title: '定价与用量',
    body: '估算费用，核对使用记录',
  },
]
const sections = [
  { title: '入门指南', url: '/guide', icon: BookOpen },
  { title: '模型文档', url: '/guide/models', icon: Layers3 },
  { title: '开发指南', url: '/guide/streaming', icon: FileText },
  { title: 'API 参考', url: '/guide/api', icon: Code2 },
  { title: '运维与帮助', url: '/guide/faq', icon: MessagesSquare },
]
function GuideMenu({
  page,
  inventory,
}: {
  page?: Chapter
  inventory: Inventory
}) {
  const { t } = useTranslation()
  const field = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLElement>(null)
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const matches = searchHandbook(term)
  const isModel = page?.slug === 'models' || page?.slug.startsWith('models/')
  let category = page?.group
  if (page?.method || page?.conditional || page?.slug === 'api') {
    category = 'API 参考'
  }
  if (isModel) category = '模型文档'
  const active = Math.max(
    0,
    sections.findIndex((s) => s.title === category)
  )
  const searching = !!term.trim()
  const modelMatches = searching
    ? guideModels(publishedModels(inventory), inventory.endpointMap, term)
    : []
  const jumpToModel =
    modelMatches[0] &&
    (!matches[0] ||
      modelMatches[0].id.toLowerCase().startsWith(term.trim().toLowerCase()))
  useEffect(() => {
    if (!searching && menu.current) {
      const anchor = menu.current.querySelector<HTMLElement>(
        '[aria-current="page"]'
      )
      if (anchor && anchor.offsetTop > menu.current.clientHeight - 50) {
        menu.current.scrollTop = Math.max(
          0,
          (anchor.parentElement?.offsetTop ?? anchor.offsetTop) - 5
        )
      }
      if (
        anchor &&
        anchor.offsetTop >
          menu.current.scrollTop + menu.current.clientHeight - 50
      ) {
        menu.current.scrollTop = anchor.offsetTop - 120
      }
    } else if (menu.current) menu.current.scrollTop = 0
  }, [page, open, searching])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
        requestAnimationFrame(() => {
          field.current?.focus()
          field.current?.select()
        })
      }
      if (e.key === 'Escape') {
        if (searching) {
          setTerm('')
          field.current?.focus()
        } else {
          setOpen(false)
          field.current?.blur()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [searching])
  return (
    <>
      <div className='cx-doc-bar'>
        <div className='cx-doc-width'>
          <button
            className='cx-doc-expand'
            type='button'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={18} /> : <PanelLeft size={18} />}目录
          </button>
          <a className='cx-doc-name' href='/guide'>
            <BookOpen size={20} />
            开发文档
          </a>
          <nav aria-label='文档分类'>
            {sections.map(({ title, url, icon: Icon }, i) => (
              <a
                key={url}
                href={url}
                aria-current={active === i ? 'location' : undefined}
              >
                <Icon size={16} />
                {title}
              </a>
            ))}
          </nav>
          <a
            className='cx-doc-spec'
            href='/cxy/openapi.json'
            download='chaoxinyun-openapi.json'
          >
            <Download size={15} />
            OpenAPI
          </a>
        </div>
      </div>
      <div className='cx-doc-side' data-open={open}>
        <label className='cx-doc-search'>
          <Search size={16} />
          <input
            type='search'
            value={term}
            ref={field}
            placeholder={t('Search APIs or parameters')}
            aria-label='搜索文档'
            onChange={(e) => {
              setTerm(e.target.value)
              inventory.requestInventory?.()
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                searching &&
                (matches[0] || jumpToModel)
              ) {
                setOpen(false)
                field.current?.blur()
                window.location.assign(
                  jumpToModel
                    ? modelDestinations(
                        modelMatches[0],
                        inventory.endpointMap,
                        term
                      ).href
                    : matchURL(matches[0], term)
                )
              }
            }}
          />
          {!searching && <kbd>Ctrl K</kbd>}
        </label>
        <nav aria-label='文档目录' ref={menu}>
          {searching ? (
            <>
              {modelMatches.length > 0 && (
                <>
                  <h3>模型文档 · {modelMatches.length}</h3>
                  {modelMatches.slice(0, 6).map((m) => (
                    <a
                      key={m.id}
                      href={
                        modelDestinations(m, inventory.endpointMap, term).href
                      }
                      onClick={() => setOpen(false)}
                      className='cx-doc-result'
                    >
                      {m.id}
                      <span>
                        {modelAPIs(m, inventory.endpointMap)
                          .map((api) => api.title)
                          .join(' · ')}
                      </span>
                    </a>
                  ))}
                  {modelMatches.length > 6 && (
                    <a
                      href={`/guide/models?q=${encodeURIComponent(term.trim())}`}
                    >
                      查看全部匹配型号
                    </a>
                  )}
                </>
              )}
              <h3 role='status'>
                {matches.length
                  ? `找到 ${matches.length} 篇文档`
                  : !modelMatches.length && '没有匹配的文档'}
              </h3>
              {matches.map((p) => (
                <a
                  href={matchURL(p, term)}
                  onClick={() => setOpen(false)}
                  key={p.slug}
                  className='cx-doc-result'
                  aria-current={p === page ? 'page' : undefined}
                >
                  {p.title}
                  <span>
                    {p.conditional && `${t('Compatibility reference')} · `}
                    {p.path || p.group}
                  </span>
                </a>
              ))}
              {!matches.length && !modelMatches.length && (
                <button
                  type='button'
                  className='cx-clear-query'
                  onClick={() => setTerm('')}
                >
                  清除搜索
                </button>
              )}
            </>
          ) : (
            grouped.map(({ group, pages }) => (
              <div key={group}>
                <h3>{group}</h3>
                {pages.map((p) => (
                  <a
                    href={documentURL(p)}
                    onClick={() => setOpen(false)}
                    key={p.slug}
                    aria-current={
                      p === page || (p.slug === 'models' && isModel)
                        ? 'page'
                        : undefined
                    }
                  >
                    {p.title}
                    {p.method && <span data-method={p.method}>{p.method}</span>}
                  </a>
                ))}
              </div>
            ))
          )}
        </nav>
      </div>
      {open && (
        <button
          className='cx-doc-shade'
          type='button'
          aria-label='关闭目录'
          onClick={() => setOpen(false)}
        />
      )}
    </>
  )
}

function DocTable({
  section,
  fragment,
}: {
  section: Section
  fragment: string
}) {
  const data = section.table
  if (!data) return null
  return (
    <div
      className='cx-doc-scroll'
      tabIndex={0}
      role='region'
      aria-label={section.title}
    >
      <table>
        <thead>
          <tr>
            {data[0].map((text) => (
              <th key={text} scope='col'>
                {text}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.slice(1).map((row) => {
            const anchor = parameterID(section, row[0])
            return (
              <tr
                key={row.join('\u0000')}
                id={anchor}
                data-current={anchor && anchor === fragment ? true : undefined}
              >
                {row.map((text, j) => (
                  <td key={data[0][j]} data-label={data[0][j]}>
                    {j === 0 && anchor ? (
                      <a href={`#${anchor}`}>{text}</a>
                    ) : (
                      text
                    )}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function DocModels({ inventory }: { inventory: Inventory }) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const [query, setQuery] = useState(
    () => new URLSearchParams(window.location.search).get('q') ?? ''
  )
  const [category, setCategory] = useState('all')
  const models = publishedModels(inventory)
  if (!models.length) return <DirectoryStatus inventory={inventory} />
  const kinds = new Set<string>(models.map((model) => model.kind))
  const categories = [
    { key: 'all', label: t('All models') },
    { key: 'chat', label: t('Language models') },
    { key: 'image', label: t('Image generation') },
    { key: 'video', label: t('Video generation') },
    { key: 'embedding', label: t('Embeddings') },
    { key: 'audio', label: t('Speech and audio') },
  ].filter(({ key }) => key === 'all' || kinds.has(key))
  const selected = kinds.has(category) ? category : 'all'
  const filtered = guideModels(models, inventory.endpointMap, query).filter(
    (model) => selected === 'all' || model.kind === selected
  )
  return (
    <>
      <label className='cx-doc-search'>
        <Search size={16} />
        <Input
          type='search'
          value={query}
          placeholder={t('Search by model, provider, resolution or API')}
          aria-label='搜索模型'
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              filtered[0]
            ) {
              window.location.assign(
                modelDestinations(filtered[0], inventory.endpointMap, query)
                  .href
              )
            }
            if (e.key === 'Escape') setQuery('')
          }}
        />
        <span role='status' className='cx-mg-count'>
          {filtered.length} / {models.length}
        </span>
      </label>
      {categories.length > 2 && (
        <div
          className='cx-mg-filters'
          role='group'
          aria-label={t('Model category')}
        >
          {categories.map(({ key, label }) => (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              key={key}
              aria-pressed={selected === key}
              onClick={() => setCategory(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className='cx-doc-models'>
        {filtered.map((m) => {
          const meta = m.active
          const { href, links, pricing } = modelDestinations(
            m,
            inventory.endpointMap,
            query
          )
          const info = [
            m.brand,
            mediaFormat(m.id)?.levels.join(' · '),
            meta?.context_length
              ? `上下文 ${meta.context_length.toLocaleString(locale)} tokens`
              : '',
            meta?.max_output_tokens
              ? `最大输出 ${meta.max_output_tokens.toLocaleString(locale)} tokens`
              : '',
          ].filter(Boolean)
          return (
            <div className='cx-doc-row' key={m.id || m.name}>
              {getLobeIcon(m.logo, 28) || <Layers3 size={26} />}
              <div>
                <strong>
                  <a className='cx-doc-id' href={href}>
                    {m.id}
                  </a>
                  {m.id && (
                    <CopyButton
                      value={m.id}
                      tooltip='复制模型 ID'
                      className='cx-copy'
                      iconClassName='size-3.5'
                    />
                  )}
                </strong>
                <div className='cx-mg-row-info'>
                  <span>{info.join(' · ')}</span>
                  {links.map((operation) => (
                    <a
                      key={operation.path}
                      title={operation.path}
                      href={operation.href}
                    >
                      {operation.title}
                    </a>
                  ))}
                </div>
                {(meta?.description || m.hint) && (
                  <small>{meta?.description || t(m.hint)}</small>
                )}
              </div>
              <nav className='cx-mg-actions' aria-label={m.id}>
                <a href={href}>
                  接口文档
                  <ChevronRight size={15} />
                </a>
                <a href={pricing}>
                  详情与定价
                  <ChevronRight size={15} />
                </a>
              </nav>
            </div>
          )
        })}
        {!filtered.length && <p>没有匹配的模型。</p>}
      </div>
    </>
  )
}
function DocCode({ section }: { section: Section }) {
  const origin = useAPIOrigin()
  const needsTLS = !origin && section.code?.includes('{{origin}}')
  const code = (section.code || '').replaceAll('{{origin}}', origin)
  return (
    <div className='cx-doc-code'>
      <div className='cx-code-head'>
        <span>{section.language}</span>
        {needsTLS ? (
          <span>尚未配置 HTTPS 地址</span>
        ) : (
          <CopyButton
            className='cx-copy'
            value={code}
            tooltip='复制代码'
            iconClassName='size-4'
          />
        )}
      </div>
      <Syntax code={code} />
    </div>
  )
}
function DocBlock({
  item,
  inventory,
  fragment,
}: {
  item: Section
  inventory: Inventory
  fragment: string
}) {
  return (
    <section id={item.id}>
      <h2>
        <a href={`#${item.id}`}>
          {item.title}
          <Hash size={17} />
        </a>
      </h2>
      {item.body && <p>{item.body}</p>}
      {item.kind === 'start' && (
        <div className='cx-doc-shortcuts'>
          {shortcuts.map(({ icon: Icon, title, href, body }) => (
            <a href={href} key={href}>
              <i>
                <Icon size={21} strokeWidth={1.75} />
              </i>
              <span>
                <strong>{title}</strong>
                <small>{body}</small>
              </span>
              <ArrowRight size={16} />
            </a>
          ))}
        </div>
      )}
      {item.kind === 'base' && <Endpoint />}
      {item.kind === 'example' && <Example entries={inventory.entries} />}
      {item.kind === 'models' && <DocModels inventory={inventory} />}
      {(item.kind === 'apis' || item.kind === 'conditional-apis') && (
        <div className='cx-doc-apis'>
          {apiGroups
            .filter(
              ({ pages }) =>
                Boolean(pages[0].conditional) ===
                (item.kind === 'conditional-apis')
            )
            .map(({ group, pages }) => (
              <div key={group}>
                <h3>{group}</h3>
                {pages.map((p) => (
                  <a href={documentURL(p)} key={p.slug}>
                    <span data-method={p.method}>{p.method}</span>
                    <code>{p.path}</code>
                    <strong>{p.title}</strong>
                    <ChevronRight size={15} />
                  </a>
                ))}
              </div>
            ))}
        </div>
      )}
      {item.kind === 'download' && (
        <a
          className='cx-doc-download'
          href='/cxy/openapi.json'
          download='chaoxinyun-openapi.json'
        >
          <Download size={16} />
          下载 OpenAPI JSON
        </a>
      )}
      {item.kind === 'download' && <OpenSourceNotice />}
      {item.table && <DocTable section={item} fragment={fragment} />}
      {item.code && <DocCode section={item} />}
      {item.links && (
        <div className='cx-doc-links'>
          {item.links.map(([label, url]) => (
            <a key={url} href={url}>
              {label}
              <ArrowRight size={14} />
            </a>
          ))}
        </div>
      )}
    </section>
  )
}
function Contents({
  page,
  article,
}: {
  page: Chapter
  article: RefObject<HTMLElement | null>
}) {
  const [current, setCurrent] = useState(page.sections[0]?.id)
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    const panel = rail.current
    const selected = panel?.querySelector('[aria-current="location"]')
    if (!panel?.clientHeight || !selected) return
    const outer = panel.getBoundingClientRect()
    const inner = selected.getBoundingClientRect()
    if (inner.top < outer.top || inner.bottom > outer.bottom) {
      panel.scrollTop += inner.top - outer.top - panel.clientHeight / 3
    }
  }, [current])
  useEffect(() => {
    // The server snapshot can still have identical ids during the first commit.
    const nodes = [...(article.current?.querySelectorAll('section[id]') ?? [])]
    const update = () => {
      const visible = nodes.filter(
        (node) => node && node.getBoundingClientRect().top < 185
      )
      setCurrent(visible.at(-1)?.id || page.sections[0]?.id)
    }
    const frame = requestAnimationFrame(update)
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [page, article])
  return (
    <aside className='cx-doc-toc' ref={rail}>
      <h3>
        <List size={16} />
        本页目录
      </h3>
      <nav aria-label='本页目录'>
        {page.sections.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            aria-current={current === s.id ? 'location' : undefined}
          >
            {s.title}
          </a>
        ))}
      </nav>
      <a href='/guide/errors'>
        <MessagesSquare size={15} />
        遇到问题
      </a>
    </aside>
  )
}
function useDocument() {
  const path = useLocation({ select: (location) => location.pathname })
  return useMemo(() => {
    const modelId = guideModelID(path)
    const slug = path.replace(/^\/guide\/?/, '').replace(/\/$/, '')
    const index = handbook.findIndex((p) => p.slug === slug)
    const page = modelId ? modelChapter(modelId) : handbook[index]
    return { modelId, index, page }
  }, [path])
}
function Reader(inventory: Inventory) {
  const { t } = useTranslation()
  const origin = useAPIOrigin()
  const { modelId, index, page } = useDocument()
  const context = articleContext(page, inventory, window.location.search)
  const endpoint = context?.endpoint ?? page?.path
  const active =
    modelId && publishedModels(inventory).find((m) => m.id === modelId)
  const ready = !!active && modelAPIs(active, inventory.endpointMap).length > 0
  const prev = handbook[index - 1]
  const next = handbook[index + 1]
  const article = useRef<HTMLElement>(null)
  const [fragment, setFragment] = useState('')
  useEffect(() => {
    if (!page) return
    let frame = 0
    const focusLink = () => {
      cancelAnimationFrame(frame)
      const hash = window.location.hash.slice(1)
      const anchor =
        hash && article.current?.querySelector(`#${CSS.escape(hash)}`)
      setFragment(anchor ? hash : '')
      if (anchor) {
        frame = requestAnimationFrame(() => anchor.scrollIntoView())
      }
    }
    focusLink()
    window.addEventListener('hashchange', focusLink)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('hashchange', focusLink)
    }
  }, [page, ready, context?.id])
  if (modelId) {
    return (
      <div className='cx-doc-width cx-doc-grid'>
        <GuideMenu page={page} inventory={inventory} />
        <article
          ref={article}
          className='cx-doc-article cx-mg-article'
          key={modelId}
        >
          <ModelDocument
            id={modelId}
            inventory={inventory}
            fragment={fragment}
          />
        </article>
        {ready && <Contents page={page} article={article} />}
      </div>
    )
  }
  return (
    <div className='cx-doc-width cx-doc-grid'>
      <GuideMenu page={page} inventory={inventory} />
      {page ? (
        <>
          <article className='cx-doc-article' ref={article} key={page.slug}>
            <div className='cx-doc-trail'>
              <a href='/guide'>文档</a>
              <ChevronRight size={13} />
              <span>{page.group}</span>
              <CopyButton
                value={`${window.location.origin}${context?.href ?? documentURL(page)}${fragment ? `#${fragment}` : ''}`}
                tooltip='复制页面链接'
                className='cx-doc-link'
                iconClassName='size-3.5'
              >
                复制链接
              </CopyButton>
            </div>
            <h1>{page.title}</h1>
            {context && (
              <div className='cx-mg-context'>
                <a href={context.url}>
                  <ArrowLeft size={14} />
                  返回 {context.id}
                </a>
                {context.request && (
                  <span>
                    首个请求示例已使用该型号。下方参数表涵盖此接口的多种型号。
                  </span>
                )}
              </div>
            )}
            <p className='cx-doc-lede'>{page.summary}</p>
            {endpoint && (
              <div className='cx-doc-endpoint'>
                <span data-method={page.method}>{page.method}</span>
                <code>{endpoint}</code>
                {origin ? (
                  <CopyButton
                    className='cx-copy'
                    tooltip='复制完整接口地址'
                    iconClassName='size-4'
                    value={origin + endpoint}
                  />
                ) : (
                  <small>尚未配置 HTTPS 地址</small>
                )}
              </div>
            )}
            {page.conditional && (
              <div className='cx-doc-hint' data-conditional='true'>
                <BookOpen size={16} />
                <span>
                  {t(
                    'This protocol requires a compatible model or tool permission.'
                  )}{' '}
                  <a href='/guide/models'>
                    {t('Check available capabilities')}
                  </a>
                </span>
              </div>
            )}
            {page.method && !page.conditional && (
              <div className='cx-doc-hint'>
                <Check size={16} />
                <span>
                  调用前先确认<a href='/guide/models'>模型与分组</a>
                  支持此接口，并完成<a href='/guide/authentication'>密钥配置</a>
                  。
                </span>
              </div>
            )}
            <details className='cx-doc-index'>
              <summary>
                <List size={16} />
                {t('On this page')}
                <ChevronDown size={16} />
              </summary>
              {page.sections.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  onClick={(event) => {
                    const container = event.currentTarget.closest('details')
                    if (container) container.open = false
                  }}
                >
                  {s.title}
                </a>
              ))}
            </details>
            {page.sections.map((item) => (
              <DocBlock
                key={item.id}
                item={
                  context?.request && item.id === 'request'
                    ? {
                        ...item,
                        body: context.requiresChannel
                          ? '请先在模型定价中选择渠道，确认实付价，将编号设为环境变量 CHANNEL_ID。即使只有一个渠道也需指定。'
                          : '以下请求将使用当前型号。执行前请确认密钥权限和模型定价。',
                        language: 'cURL',
                        code: context.request,
                      }
                    : item
                }
                inventory={inventory}
                fragment={fragment}
              />
            ))}
            <div className='cx-doc-neighbors'>
              {prev && (
                <a href={documentURL(prev)}>
                  <span>
                    <ArrowLeft size={15} />
                    上一篇
                  </span>
                  {prev.title}
                </a>
              )}
              {next && (
                <a data-next href={documentURL(next)}>
                  <span>
                    下一篇
                    <ArrowRight size={15} />
                  </span>
                  {next.title}
                </a>
              )}
            </div>
          </article>
          <Contents page={page} article={article} />
        </>
      ) : (
        <article className='cx-doc-article'>
          <h1>未找到文档</h1>
          <p>
            可以使用侧栏搜索，或<a href='/guide'>返回文档首页</a>。
          </p>
        </article>
      )}
    </div>
  )
}
export function GuidePage() {
  const { page, modelId } = useDocument()
  const needsInventory =
    !!modelId ||
    new URLSearchParams(window.location.search).has('model') ||
    page?.sections.some((s) => s.kind === 'models' || s.kind === 'example')
  return <Portal page='guide' reader={Reader} needsInventory={needsInventory} />
}
