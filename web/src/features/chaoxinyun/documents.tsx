import { useLocation } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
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
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { useAPIOrigin } from '@/hooks/use-api-origin'
import { getLobeIcon } from '@/lib/lobe-icon'

import { documentedFamilies } from './catalog'
import { Example, Endpoint } from './guide'
import {
  type Chapter,
  type Section,
  apiGroups,
  documentURL,
  grouped,
  handbook,
  searchHandbook,
} from './handbook'
import { Portal, type Inventory } from './index'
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
    title: '模型与能力',
    body: '查找模型 ID 和接口类型',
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
  { title: '开发指南', url: '/guide/streaming', icon: FileText },
  { title: 'API 参考', url: '/guide/api', icon: Code2 },
  { title: '运维与帮助', url: '/guide/faq', icon: MessagesSquare },
]
function GuideMenu({ page }: { page?: Chapter }) {
  const field = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLElement>(null)
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const matches = searchHandbook(term)
  const active =
    page?.method || page?.slug === 'api'
      ? 2
      : Math.max(
          0,
          sections.findIndex((s) => s.title === page?.group)
        )
  const searching = !!term.trim()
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
            placeholder='搜索文档'
            aria-label='搜索文档'
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                searching &&
                matches[0]
              ) {
                window.location.assign(documentURL(matches[0]))
              }
            }}
          />
          {!searching && <kbd>Ctrl K</kbd>}
        </label>
        <nav aria-label='文档目录' ref={menu}>
          {searching ? (
            <>
              <h3 role='status'>
                {matches.length
                  ? `找到 ${matches.length} 篇文档`
                  : '没有匹配的文档'}
              </h3>
              {matches.map((p) => (
                <a
                  href={documentURL(p)}
                  key={p.slug}
                  className='cx-doc-result'
                  aria-current={p === page ? 'page' : undefined}
                >
                  {p.title}
                  <span>{p.path || p.group}</span>
                </a>
              ))}
              {!matches.length && (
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
                    key={p.slug}
                    aria-current={p === page ? 'page' : undefined}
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

function DocTable({ data }: { data: string[][] }) {
  return (
    <div className='cx-doc-scroll' tabIndex={0}>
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
          {data.slice(1).map((row) => (
            <tr key={row.join('\u0000')}>
              {row.map((text, j) => (
                <td key={data[0][j]} data-label={data[0][j]}>
                  {text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function DocModels({
  inventory,
  families,
}: {
  inventory: Inventory
  families: boolean
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const { enabled, blocked, loading, error, entries, retry } = inventory
  const provider = families
    ? new URLSearchParams(window.location.search).get('provider')
    : null
  const models = (families ? documentedFamilies : entries).filter((m) =>
    families ? !provider || m.brand === provider : !!m.active
  )
  if (!families) {
    if (!enabled) {
      return (
        <p>
          本站未公开模型价格。可使用项目密钥查询{' '}
          <a href='/guide/list-models'>模型列表</a>。
        </p>
      )
    }
    if (blocked) {
      return (
        <p>
          请先<a href='/sign-in?redirect=%2Fguide%2Fmodels'>登录</a>
          查看分组可用的模型。
        </p>
      )
    }
    if (loading) return <p role='status'>正在获取模型信息…</p>
    if (error) {
      return (
        <p role='alert'>
          模型信息获取失败。
          <button type='button' onClick={retry}>
            重新加载
          </button>
        </p>
      )
    }
  }
  if (!models.length) {
    return (
      <p>
        暂无相关模型。<a href='/market'>查看模型库</a>
      </p>
    )
  }
  const filtered = models.filter((m) =>
    [m.id, m.name, m.brand].some((v) =>
      v?.toLowerCase().includes(query.trim().toLowerCase())
    )
  )
  return (
    <>
      {models.length > 6 && (
        <label className='cx-doc-search'>
          <Search size={16} />
          <input
            type='search'
            value={query}
            placeholder='搜索模型 ID 或供应商'
            aria-label='搜索模型'
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      <div className='cx-doc-models'>
        {filtered.map((m) => {
          const meta = m.active
          const info = [
            m.brand,
            meta?.supported_endpoint_types?.join(' / '),
            meta?.context_length
              ? `上下文 ${meta.context_length.toLocaleString()} tokens`
              : '',
            meta?.max_output_tokens
              ? `最大输出 ${meta.max_output_tokens.toLocaleString()} tokens`
              : '',
          ].filter(Boolean)
          return (
            <div className='cx-doc-row' key={m.id || m.name}>
              {getLobeIcon(m.logo, 28) || <Layers3 size={26} />}
              <div>
                <strong>
                  {m.id || m.name}
                  {m.id && (
                    <CopyButton
                      value={m.id}
                      tooltip='复制模型 ID'
                      className='cx-copy'
                      iconClassName='size-3.5'
                    />
                  )}
                </strong>
                <span>{info.join(' · ')}</span>
                {(meta?.description || m.hint) && (
                  <small>{meta?.description || t(m.hint)}</small>
                )}
              </div>
              {m.id ? (
                <a href={`/pricing/${encodeURIComponent(m.id)}`}>
                  详情与定价
                  <ChevronRight size={15} />
                </a>
              ) : (
                <span>可接入</span>
              )}
            </div>
          )
        })}
        {!filtered.length && <p>没有匹配的模型。</p>}
      </div>
      {provider && (
        <a className='cx-doc-more' href='/guide/channels#channels'>
          查看全部系列 <ArrowRight size={15} />
        </a>
      )}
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
}: {
  item: Section
  inventory: Inventory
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
      {(item.kind === 'models' || item.kind === 'families') && (
        <DocModels inventory={inventory} families={item.kind === 'families'} />
      )}
      {item.kind === 'apis' && (
        <div className='cx-doc-apis'>
          {apiGroups.map(({ group, pages }) => (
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
      {item.table && <DocTable data={item.table} />}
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
function Contents({ page }: { page: Chapter }) {
  const [current, setCurrent] = useState(page.sections[0]?.id)
  useEffect(() => {
    const nodes = page.sections.map((item) =>
      document.querySelector(`#${CSS.escape(item.id)}`)
    )
    const update = () => {
      const visible = nodes.filter(
        (node) => node && node.getBoundingClientRect().top < 185
      )
      setCurrent(visible.at(-1)?.id || page.sections[0]?.id)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [page])
  return (
    <aside className='cx-doc-toc'>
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
function Reader(inventory: Inventory) {
  const origin = useAPIOrigin()
  const slug = useLocation({
    select: (location) =>
      location.pathname.replace(/^\/guide\/?/, '').replace(/\/$/, ''),
  })
  const index = handbook.findIndex((p) => p.slug === slug)
  const page = handbook[index]
  const prev = handbook[index - 1]
  const next = handbook[index + 1]
  useEffect(() => {
    if (!page) return
    const anchor = window.location.hash.slice(1)
    if (anchor && page.sections.some((s) => s.id === anchor)) {
      const frame = requestAnimationFrame(() =>
        document.querySelector(`#${anchor}`)?.scrollIntoView()
      )
      return () => cancelAnimationFrame(frame)
    }
  }, [page])
  return (
    <div className='cx-doc-width cx-doc-grid'>
      <GuideMenu page={page} />
      {page ? (
        <>
          <article className='cx-doc-article' key={page.slug}>
            <div className='cx-doc-trail'>
              <a href='/guide'>文档</a>
              <ChevronRight size={13} />
              <span>{page.group}</span>
              <CopyButton
                value={window.location.origin + documentURL(page)}
                tooltip='复制页面链接'
                className='cx-doc-link'
                iconClassName='size-3.5'
              >
                复制链接
              </CopyButton>
            </div>
            <h1>{page.title}</h1>
            <p className='cx-doc-lede'>{page.summary}</p>
            {page.path && (
              <div className='cx-doc-endpoint'>
                <span data-method={page.method}>{page.method}</span>
                <code>{page.path}</code>
                {origin ? (
                  <CopyButton
                    className='cx-copy'
                    tooltip='复制完整接口地址'
                    iconClassName='size-4'
                    value={origin + page.path}
                  />
                ) : (
                  <small>尚未配置 HTTPS 地址</small>
                )}
              </div>
            )}
            {page.method && (
              <div className='cx-doc-hint'>
                <Check size={16} />
                <span>
                  调用前先确认<a href='/guide/models'>模型与分组</a>
                  支持此接口，并完成<a href='/guide/authentication'>密钥配置</a>
                  。
                </span>
              </div>
            )}
            {page.sections.map((item) => (
              <DocBlock key={item.id} item={item} inventory={inventory} />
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
          <Contents page={page} />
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
  return <Portal page='guide' reader={Reader} />
}
