import {
  ArrowRight,
  Building2,
  Globe2,
  CloudCog,
  Server,
  ShieldCheck,
  Layers3,
  FileCheck2,
  BookOpen,
  DatabaseZap,
  CodeXml,
  Blocks,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CloudSelect } from '@/components/cloud-select'
import { Input } from '@/components/ui/input'
import { toIntlLocale } from '@/i18n/languages'
import { formatLocalCurrencyAmount } from '@/lib/currency'

import { Portal } from './index'
import {
  rates,
  capacity,
  estimateDelivery,
  type DeliveryType,
  type ServerKind,
} from './infrastructure'
import { PageHeader } from './page-header'
import { ServerPlans } from './server-plans'

import './business.css'

type Page = 'about' | 'cdn' | 'servers'
function useMoney() {
  const { i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  return (n: number) =>
    formatLocalCurrencyAmount(n, {
      digitsLarge: 2,
      digitsSmall: 2,
      abbreviate: false,
      locale,
    })
}

function Intro({ page }: { page: Page }) {
  const { t } = useTranslation()
  const data = {
    about: {
      title: t('About Chaoxinyun'),
      summary: t(
        'Explore our model APIs, server infrastructure and content delivery services.'
      ),
      link: '#company',
      cta: t('Our company'),
      art: 'cloud-city',
      other: '#services',
      learn: t('Explore our services'),
    },
    servers: {
      title: t('Server rental and colocation'),
      summary: t(
        'Compare rental, colocation and protected servers across regions and estimate your costs.'
      ),
      link: '#rates',
      cta: t('Compare plans'),
      art: 'servers',
      other: '#options',
      learn: t('Choosing a service'),
    },
    cdn: {
      title: t('CDN acceleration'),
      summary: t(
        'Compare static and full-site acceleration by traffic, bandwidth and requests.'
      ),
      link: '#rates',
      cta: t('View reference rates'),
      art: 'delivery',
      other: '#estimate',
      learn: t('Estimate traffic costs'),
    },
  }[page]
  return (
    <PageHeader
      title={data.title}
      summary={data.summary}
      primary={{ href: data.link, label: data.cta }}
      secondary={{ href: data.other, label: data.learn }}
      art={<img width={660} height={410} alt='' src={`/cxy/${data.art}.svg`} />}
    />
  )
}
function Company() {
  const { t } = useTranslation()
  return (
    <div className='cx-business'>
      <Intro page='about' />
      <section id='company' className='cx-container cx-company-intro'>
        <div className='cx-company-illustration'>
          <img src='/cxy/brand-home.webp' loading='lazy' alt='' />
        </div>
        <div>
          <h2>{t('Zhejiang Chaoxinyun Computing Co., Ltd.')}</h2>
          <p>
            {t(
              'Chaoxinyun provides model APIs, server rental and colocation, and CDN acceleration for businesses and developers.'
            )}
          </p>
          <p>
            {t(
              'A team building an AI application can test models in the browser, create a key for each project and track usage. It can also compare hosting options for the application and estimate the cost of delivering static assets to its users.'
            )}
          </p>
          <a className='cx-textlink' href='/guide'>
            {t('Documentation')}
            <ArrowRight size={16} />
          </a>
        </div>
      </section>
      <section id='services' className='cx-company-services'>
        <div className='cx-container'>
          <h2>{t('Our services')}</h2>
          <div className='cx-industries'>
            {[
              {
                art: 'brand-access.webp',
                name: t('Model API'),
                desc: t(
                  'Use one project key to call compatible models, switch models and check request costs in the console.'
                ),
                href: '/market',
                label: t('Model library'),
              },
              {
                art: 'servers.svg',
                name: t('Server rental and colocation'),
                desc: t(
                  'Rent a dedicated machine or house your own hardware. Compare rack height, network and protection options.'
                ),
                href: '/servers',
                label: t('Compare plans'),
              },
              {
                art: 'delivery.svg',
                name: t('CDN acceleration'),
                desc: t(
                  'Compare static and full-site delivery by traffic, bandwidth and requests.'
                ),
                href: '/cdn',
                label: t('View reference rates'),
              },
            ].map(({ art, name, desc, href, label }) => (
              <a key={href} href={href}>
                <div>
                  <img loading='lazy' src={`/cxy/${art}`} alt='' />
                </div>
                <h3>{name}</h3>
                <p>{desc}</p>
                <span>
                  {label}
                  <ArrowRight size={16} />
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <section className='cx-company-records cx-container'>
        <h2>{t('Company information')}</h2>
        <dl>
          <div>
            <dt>
              <Building2 />
              {t('Registered company')}
            </dt>
            <dd>{t('Zhejiang Chaoxinyun Computing Co., Ltd.')}</dd>
          </div>
          <div>
            <dt>
              <Globe2 />
              {t('ICP filing')}
            </dt>
            <dd>
              <a
                href='https://beian.miit.gov.cn/'
                target='_blank'
                rel='noopener noreferrer'
              >
                浙ICP备2022008730号
                <ArrowRight size={15} />
              </a>
            </dd>
          </div>
          <div>
            <dt>
              <FileCheck2 />
              {t('Value-added telecommunications license')}
            </dt>
            <dd>B1-20233024</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
function Servers() {
  const { t } = useTranslation()
  const money = useMoney()
  const [choice, setChoice] = useState<ServerKind>('rental')
  const kinds = [
    {
      key: 'rental',
      icon: Server,
      title: t('Dedicated server rental'),
      desc: t(
        'For teams that need a dedicated server without purchasing hardware. Start by comparing CPU, memory and disk size.'
      ),
    },
    {
      key: 'colocation',
      icon: DatabaseZap,
      title: t('Server colocation'),
      desc: t(
        'For existing hardware. Check rack height, network requirements and the number of IP addresses before moving equipment.'
      ),
    },
    {
      key: 'defense',
      icon: ShieldCheck,
      title: t('DDoS-protected servers'),
      desc: t(
        'For public-facing services with additional traffic protection needs. Match protection capacity and service bandwidth separately.'
      ),
    },
  ] as const
  return (
    <div className='cx-business'>
      <Intro page='servers' />
      <section className='cx-container cx-business-block' id='rates'>
        <div className='cx-business-heading'>
          <h2>{t('Server reference rates')}</h2>
        </div>
        <div
          className='cx-rate-tabs'
          role='group'
          aria-label={t('Server type')}
        >
          {kinds.map(({ title, key, icon: Icon }) => (
            <button
              key={key}
              type='button'
              aria-pressed={choice === key}
              onClick={() => setChoice(key)}
            >
              <Icon size={18} />
              {title}
            </button>
          ))}
        </div>
        <ServerPlans kind={choice} money={money} />
        <p className='cx-business-note'>
          {choice === 'colocation' &&
            t('Rack sizes above 4U need a separate quote. ')}
          {t(
            'Prices are in CNY for the configuration shown. Final rates depend on available hardware, network and term.'
          )}
        </p>
      </section>
      <section className='cx-business-shade' id='options'>
        <div className='cx-container'>
          <h2>{t('Choosing a service')}</h2>
          <div className='cx-service-use'>
            {kinds.map(({ icon: Icon, title, desc, key }) => (
              <a key={key} href='#rates' onClick={() => setChoice(key)}>
                <Icon />
                <h3>{title}</h3>
                <p>{desc}</p>
                <span>
                  {t('Compare plans')} <ArrowRight size={16} />
                </span>
              </a>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
function Estimator({ type }: { type: DeliveryType }) {
  const { t } = useTranslation()
  const money = useMoney()
  const [amount, setAmount] = useState('50')
  const [unit, setUnit] = useState('TB')
  const [statics, setStatics] = useState('0')
  const [dynamic, setDynamic] = useState('0')
  const full = type === 'full'
  const result = estimateDelivery(
    type,
    Number(amount) * (unit === 'TB' ? 1024 : 1),
    Number(statics),
    Number(dynamic)
  )
  return (
    <section className='cx-estimator' id='estimate'>
      <div>
        <h2>{t('Estimate traffic costs')}</h2>
        <p>
          {full
            ? t('Full-site packages add static and dynamic request charges.')
            : t(
                'The selected tier applies to the entire package. 1 TB equals 1,024 GB.'
              )}
        </p>
        <div className='cx-estimate-fields'>
          <div>
            <label htmlFor='cdn-volume'>{t('Package size')}</label>
            <div>
              <Input
                type='number'
                id='cdn-volume'
                inputMode='decimal'
                min={unit === 'TB' ? 1 / 1024 : 1}
                step='any'
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <CloudSelect
                label={t('Traffic unit')}
                value={unit}
                options={['GB', 'TB'].map((label) => ({ label, value: label }))}
                onChange={setUnit}
              />
            </div>
          </div>
          {full && (
            <>
              <label>
                {t('Static requests (10k)')}
                <Input
                  type='number'
                  inputMode='decimal'
                  min={0}
                  step='any'
                  value={statics}
                  onChange={(e) => setStatics(e.target.value)}
                />
              </label>
              <label>
                {t('Dynamic requests (10k)')}
                <Input
                  type='number'
                  inputMode='decimal'
                  min={0}
                  step='any'
                  value={dynamic}
                  onChange={(e) => setDynamic(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
      </div>
      <div className='cx-estimate-total' aria-live='polite'>
        <span>
          {full ? t('Full-site acceleration') : t('Static acceleration')} ·{' '}
          {t('Estimated cost')}
        </span>
        {result ? (
          <>
            <strong>{money(result.total)}</strong>
            <span>
              {capacity(result.gb)} · {money(result.rate)} / GB
              {full &&
                ` + ${t('Request charges')} ${money(result.requestCost)}`}
            </span>
          </>
        ) : (
          <p>{t('Enter at least 1 GB and non-negative request counts.')}</p>
        )}
      </div>
    </section>
  )
}
function Delivery() {
  const { t } = useTranslation()
  const money = useMoney()
  const [type, setType] = useState<DeliveryType>('static')
  const data = rates.traffic[type]
  const full = type === 'full'
  const types = [
    { key: 'static', title: t('Static acceleration'), icon: Layers3 },
    { key: 'full', title: t('Full-site acceleration'), icon: CloudCog },
  ] as const
  return (
    <div className='cx-business'>
      <Intro page='cdn' />
      <div className='cx-container cx-business-block' id='rates'>
        <div className='cx-business-heading'>
          <h2>{t('Mainland China reference rates')}</h2>
        </div>
        <div
          className='cx-rate-tabs'
          role='group'
          aria-label={t('Acceleration mode')}
        >
          {types.map(({ key, title, icon: Icon }) => (
            <button
              key={key}
              type='button'
              aria-pressed={type === key}
              onClick={() => setType(key)}
            >
              <Icon size={18} />
              {title}
            </button>
          ))}
        </div>
        <div className='cx-rate-context'>
          <Globe2 size={18} />
          {full
            ? t('For dynamic pages and APIs with static files.')
            : t('For images, downloads, video and static website assets.')}
        </div>
        <div className='cx-rate-grid'>
          <div className='cx-rate-table'>
            <table>
              <caption>{t('Prepaid traffic packages')}</caption>
              <thead>
                <tr>
                  <th scope='col'>{t('Package size')}</th>
                  <th scope='col'>{t('Price per GB')}</th>
                </tr>
              </thead>
              <tbody>
                {data.map(({ min, price }, i) => (
                  <tr key={min}>
                    <td>
                      {i === data.length - 1 ? '≥ ' : ''}
                      {capacity(min)}
                      {i < data.length - 1 &&
                        ` – < ${capacity(data[i + 1].min)}`}
                    </td>
                    <td>
                      <b>{money(price)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className='cx-rate-table'>
            <table>
              <caption>{t('Daily peak bandwidth')}</caption>
              <thead>
                <tr>
                  <th scope='col'>{t('Bandwidth range')}</th>
                  <th scope='col'>{t('Price per Mbps per day')}</th>
                </tr>
              </thead>
              <tbody>
                {rates.bandwidth[type].map(({ range, price }) => (
                  <tr key={range}>
                    <td>{range}</td>
                    <td>
                      <b>{money(price)}</b>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        {full && (
          <div className='cx-request-rate'>
            <strong>{t('Request charges')}</strong>
            <span>
              {t('Static requests (HTTPS / QUIC)')}{' '}
              <b>{money(rates.requests.static)}</b> / {t('10,000 requests')}
            </span>
            <span>
              {t('Dynamic requests (HTTP / HTTPS / QUIC)')}{' '}
              <b>{money(rates.requests.dynamic)}</b> / {t('10,000 requests')}
            </span>
          </div>
        )}
        <p className='cx-business-note'>
          {t(
            'Traffic tiers include the lower end. Bandwidth tiers include the upper end. Package and bandwidth prices are alternatives. All prices are in CNY for reference.'
          )}
        </p>
        <Estimator type={type} />
      </div>
      <section className='cx-business-shade'>
        <div className='cx-container'>
          <h2>{t('Where CDN helps')}</h2>
          <div className='cx-service-use'>
            {[
              {
                icon: Blocks,
                title: t('Websites and applications'),
                text: t(
                  'Cache images, stylesheets and scripts near users so that repeated visits send fewer requests to the origin.'
                ),
              },
              {
                icon: BookOpen,
                title: t('Downloads and media'),
                text: t(
                  'Distribute software, documents and video through edge nodes to reduce bandwidth peaks at the origin.'
                ),
              },
              {
                icon: CodeXml,
                title: t('Interactive services'),
                text: t(
                  'Separate cacheable assets from authenticated or personalized API calls. Keep private responses out of shared caches.'
                ),
              },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <Icon />
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
export function AboutPage() {
  return <Portal page='about' reader={Company} />
}
export function ServerPage() {
  return <Portal page='servers' reader={Servers} />
}
export function CDNPage() {
  return <Portal page='cdn' reader={Delivery} />
}
