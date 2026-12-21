import {
  ArrowRight,
  Atom,
  Boxes,
  ChevronLeft,
  ChevronRight,
  CircuitBoard,
  LockKeyhole,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { CopyButton } from '@/components/copy-button'
import { useAPIOrigin } from '@/hooks/use-api-origin'
import { apiProtocols } from '@/lib/api-origin'
import { getLobeIcon } from '@/lib/lobe-icon'

export function Hero() {
  const { t, i18n } = useTranslation()
  const [active, setActive] = useState(0)
  const [paused, setPaused] = useState(
    () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  )
  const [hovering, setHovering] = useState(false)
  const [protocol, setProtocol] = useState(apiProtocols[0].value)
  const origin = useAPIOrigin()
  const target =
    apiProtocols.find((item) => item.value === protocol) ?? apiProtocols[0]
  const api = origin + target.path
  const space = i18n.language.startsWith('zh') ? '' : ' '
  const slides = [
    {
      lead: t('All-in-one'),
      accent: t('Model API'),
      end: t('Service'),
      detail: t(
        'Connect to multiple AI models with one OpenAI-compatible API.'
      ),
      link: '',
      action: '',
    },
    {
      lead: t('Find your next'),
      accent: t('AI model'),
      end: '',
      detail: t('Compare language, image, video, speech and embedding models.'),
      link: '/market',
      action: t('Explore models'),
    },
    {
      lead: t('From a key to your'),
      accent: t('first API call'),
      end: '',
      detail: t(
        'Choose your development language and copy a ready-to-run example.'
      ),
      link: '/guide/quickstart',
      action: t('Quick start'),
    },
  ]
  const actions = [
    {
      label: t('Model library'),
      note: t('Compare capabilities and prices'),
      path: '/market',
    },
    {
      label: t('Playground'),
      note: t('Try a model in your browser'),
      path: '/playground',
    },
    {
      label: t('Documentation'),
      note: t('Browse APIs and SDK examples'),
      path: '/guide',
    },
  ]
  const count = slides.length
  useEffect(() => {
    if (paused || hovering) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive((current) => (current + 1) % count)
    }, 10500)
    return () => window.clearInterval(timer)
  }, [count, paused, hovering])
  function select(index: number) {
    setPaused(true)
    setActive((index + count) % count)
  }
  return (
    <section
      className='cx-stage'
      data-slide={active}
      aria-label={t('Products and services')}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          (e.target as HTMLElement).closest('[role=combobox],[role=listbox]')
        ) {
          return
        }
        if (e.key === 'ArrowRight') select(active + 1)
        if (e.key === 'ArrowLeft') select(active - 1)
      }}
    >
      <div className='cx-horizon' aria-hidden='true' />
      <div className='cx-stage-inner cx-container'>
        <div className='cx-api-strip'>
          <CloudSelect
            options={apiProtocols}
            value={protocol}
            onChange={setProtocol}
            label={t('API protocol')}
            className='cx-protocol-switch'
          />
          <div aria-live='polite'>
            <span className='cx-api-label'>
              {protocol === 'anthropic' ? 'POST' : 'Base URL'}
            </span>
            <code title={api}>{api}</code>
            {origin ? (
              <CopyButton
                value={api}
                tooltip={t('Copy API address')}
                iconClassName='size-4'
                className='cx-copy'
              />
            ) : (
              <small>
                <LockKeyhole size={13} />
                {t('HTTPS address not configured')}
              </small>
            )}
          </div>
          <a href={target.guide}>
            {protocol === 'openai' ? t('Quick start') : t('API reference')}
            <ArrowRight size={16} />
          </a>
        </div>
        <div
          className='cx-scenes'
          aria-live={paused ? 'polite' : 'off'}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
          onFocus={() => setPaused(true)}
        >
          {slides.map((slide, index) => {
            const selected = active === index
            const Title = selected ? 'h1' : 'div'
            return (
              <div
                className='cx-scene'
                key={slide.accent}
                aria-hidden={!selected}
                inert={!selected}
              >
                <Title className='cx-scene-title'>
                  {slide.lead}
                  {space}
                  <strong>{slide.accent}</strong>
                  {slide.end && space}
                  {slide.end}
                </Title>
                <p>{slide.detail}</p>
                {slide.link ? (
                  <a className='cx-stage-action' href={slide.link}>
                    {slide.action}
                    <ArrowRight size={20} />
                  </a>
                ) : (
                  <div className='cx-blur-links'>
                    {actions.map(({ label, note, path }) => (
                      <a key={path} href={path}>
                        <strong>
                          {label}
                          <ArrowRight size={22} />
                        </strong>
                        <span>{note}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div
          className='cx-slide-controls'
          role='group'
          aria-label={t('Slide controls')}
        >
          <button
            type='button'
            onClick={() => select(active - 1)}
            aria-label={t('Previous slide')}
          >
            <ChevronLeft size={16} />
          </button>
          {slides.map((item, i) => (
            <button
              type='button'
              aria-label={item.lead + space + item.accent + space + item.end}
              key={item.accent}
              aria-pressed={active === i}
              onClick={() => select(i)}
            >
              <span />
            </button>
          ))}
          <button
            type='button'
            onClick={() => select(active + 1)}
            aria-label={t('Next slide')}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    </section>
  )
}

type ServiceLink = {
  title: string
  url: string
  tags: string[]
  body: string
  items: [string, string?][]
}
type ServiceGroup = {
  title: string
  subtitle: string
  icon: LucideIcon
  products: ServiceLink[]
}
export function Products() {
  const { t } = useTranslation()
  const groups: ServiceGroup[] = [
    {
      title: t('Model services'),
      subtitle: t('Choose a model for your application'),
      icon: Atom,
      products: [
        {
          title: t('Language model API'),
          url: '/market?category=chat',
          tags: [t('Conversation'), t('Reasoning'), t('Coding')],
          body: t(
            'Explore models for writing, code review and long-document analysis. Check availability in the model library.'
          ),
          items: [
            ['DeepSeek', 'DeepSeek.Color'],
            ['Kimi', 'Kimi.Color'],
            ['Qwen', 'Qwen.Color'],
          ],
        },
        {
          title: t('Image and video models'),
          url: '/guide/multimodal',
          tags: [t('Image generation'), t('Video generation')],
          body: t(
            'Start with a prompt or reference image. Review request formats for creative and product workflows.'
          ),
          items: [
            ['GPT Image', 'OpenAI'],
            ['Gemini', 'Gemini.Color'],
            ['Kling', 'Kling.Color'],
          ],
        },
      ],
    },
    {
      title: t('Developer tools'),
      subtitle: t('From browser testing to your first request'),
      icon: Boxes,
      products: [
        {
          title: t('Playground'),
          url: '/playground',
          tags: [t('No code'), t('Streaming'), t('Parameters')],
          body: t(
            'Choose an available model, adjust the prompt and compare replies before integrating it into your app.'
          ),
          items: [['Temperature'], ['Top P'], ['Max Tokens']],
        },
        {
          title: t('API integration'),
          url: '/guide/quickstart',
          tags: [t('OpenAI compatible'), t('Code examples')],
          body: t(
            'Configure one Base URL and a project key. Copy a request in your preferred language to get started.'
          ),
          items: [['cURL'], ['Python'], ['Node.js']],
        },
      ],
    },
    {
      title: t('API management'),
      subtitle: t('Manage access and monitor spending'),
      icon: CircuitBoard,
      products: [
        {
          title: t('API key management'),
          url: '/keys',
          tags: [t('Access control'), t('IP restrictions')],
          body: t(
            'Issue a separate key for each application. Set an expiry date and restrict which models it can access.'
          ),
          items: [[t('Key quota')], [t('Model limits')]],
        },
        {
          title: t('Usage and billing'),
          url: '/pricing',
          tags: [t('Model pricing'), t('Usage details')],
          body: t(
            'Compare input and output prices, estimate costs and reconcile each request with your usage logs.'
          ),
          items: [[t('Per token')], [t('Per request')]],
        },
      ],
    },
  ]
  return (
    <section className='cx-products' id='models'>
      <div className='cx-container'>
        <h2 className='cx-home-title'>
          {t('Products and services for AI development')}
        </h2>
        <div className='cx-columns'>
          {groups.map((group) => (
            <article key={group.title}>
              <header>
                <group.icon size={84} strokeWidth={0.65} aria-hidden='true' />
                <h3>{group.title}</h3>
                <p>{group.subtitle}</p>
              </header>
              {group.products.map((product) => (
                <a
                  className='cx-product'
                  key={product.title}
                  href={product.url}
                >
                  <h4>
                    {product.title}
                    <ArrowRight size={19} />
                  </h4>
                  <div>
                    {product.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                  <p>{product.body}</p>
                  <div>
                    {product.items.map(([label, icon]) => (
                      <b key={label}>
                        {icon && getLobeIcon(icon, 17)}
                        {label}
                      </b>
                    ))}
                  </div>
                </a>
              ))}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
export function Invitation() {
  const { t } = useTranslation()
  return (
    <section className='cx-invitation'>
      <h2>{t('Bring your next AI idea to life')}</h2>
      <a href='/keys'>
        {t('Create an API key')} <ArrowRight size={18} />
      </a>
    </section>
  )
}

export function EdgeNetwork() {
  const { t } = useTranslation()
  return (
    <section className='cx-edge' id='network' aria-labelledby='cx-edge-title'>
      <div className='cx-container cx-edge-inner'>
        <div className='cx-edge-copy'>
          <h2 id='cx-edge-title'>{t('A nationwide edge network')}</h2>
          <p>
            {t(
              'Deliver content from nearby nodes and protect your origin against attacks.'
            )}
          </p>
          <dl className='cx-edge-metrics'>
            <div>
              <dt>{t('Edge security nodes')}</dt>
              <dd>
                150<span>+</span>
              </dd>
            </div>
            <div>
              <dt>{t('Network protection capacity')}</dt>
              <dd>
                10 <small>Tbps</small>
                <span>+</span>
              </dd>
            </div>
          </dl>
          <div className='cx-page-actions'>
            <a href='/cdn'>
              {t('CDN acceleration')} <ArrowRight size={17} aria-hidden />
            </a>
            <a href='/about'>
              {t('About Chaoxinyun')} <ArrowRight size={17} aria-hidden />
            </a>
          </div>
        </div>
        <img
          className='cx-edge-globe'
          src='/cxy/edge-earth.svg'
          width='720'
          height='558'
          decoding='async'
          loading='lazy'
          alt=''
        />
      </div>
    </section>
  )
}
