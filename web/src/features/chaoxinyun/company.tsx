import { ArrowDown, ArrowUpRight, ExternalLink, FileCheck2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function Company() {
  const { t } = useTranslation()
  return (
    <div className='cx-business cx-company-profile'>
      <header className='cx-company-hero'>
        <img
          src='/cxy/company/campus.webp'
          width='1672'
          height='941'
          alt={t('Office building illustration')}
          fetchPriority='high'
        />
        <div className='cx-container'>
          <h1>{t('About Chaoxinyun')}</h1>
          <p>
            {t(
              'Edge computing, cloud security, data centers and artificial intelligence'
            )}
          </p>
          <nav
            className='cx-page-actions'
            aria-label={t('Company information')}
          >
            <a href='#company'>
              {t('Our company')} <ArrowDown size={17} />
            </a>
            <a href='#credentials'>
              {t('Company credentials')} <FileCheck2 size={17} />
            </a>
          </nav>
        </div>
      </header>
      <dl className='cx-container cx-company-figures'>
        <div>
          <dt>{t('Edge security nodes')}</dt>
          <dd>150+</dd>
        </div>
        <div>
          <dt>{t('Network protection capacity')}</dt>
          <dd>
            10 <small>Tbps</small>
            <span>+</span>
          </dd>
        </div>
        <div>
          <dt>{t('Team size')}</dt>
          <dd>100+</dd>
        </div>
        <div>
          <dt>{t('Share of technical staff')}</dt>
          <dd>
            70%<span>+</span>
          </dd>
        </div>
      </dl>
      <section className='cx-container cx-company-story' id='company'>
        <div>
          <h2>{t('Our company')}</h2>
          <p>
            {t(
              'Founded in 2022, Chaoxinyun is based in Jiaxing, Zhejiang, with branches in Shanghai, Hangzhou and Huzhou. We provide edge computing, cloud security, data center and AI services.'
            )}
          </p>
          <h3>{t('Our network and customers')}</h3>
          <p>
            {t(
              'We work with China Telecom, China Unicom and China Mobile to operate over 150 edge security nodes across China. Our platform allocates compute, network and storage resources across these nodes, with over 10 Tbps of network protection capacity.'
            )}
          </p>
          <p>
            {t(
              'Our customers include Alibaba, Tencent and Huawei. We provide cloud services and integrated solutions for gaming, e-commerce, logistics, video, Internet and financial services.'
            )}
          </p>
          <h3>{t('Technical team')}</h3>
          <p>
            {t(
              'More than 70% of our team of over 100 people work in technical roles. Specialists in virtualization, networking, storage and cloud security monitor our data centers and respond to incidents around the clock.'
            )}
          </p>
          <nav
            className='cx-company-links'
            aria-label={t('Our services')}
            id='services'
          >
            <a href='/market'>
              {t('Model API')} <ArrowUpRight size={15} />
            </a>
            <a href='/servers'>
              {t('Server rental and colocation')} <ArrowUpRight size={15} />
            </a>
            <a href='/cdn'>
              {t('CDN acceleration')} <ArrowUpRight size={15} />
            </a>
          </nav>
        </div>
        <figure className='cx-company-scenes'>
          <img
            src='/cxy/company/workplace.webp'
            width='1672'
            height='941'
            loading='lazy'
            alt={t('Office workstations')}
          />
          <img
            src='/cxy/company/entry.webp'
            width='1672'
            height='941'
            loading='lazy'
            alt={t('Entrance gates')}
          />
          <img
            src='/cxy/company/datacenter.webp'
            width='1672'
            height='941'
            loading='lazy'
            alt={t('Data center racks')}
          />
          <figcaption>{t('Office and data center illustrations')}</figcaption>
        </figure>
      </section>
      <section className='cx-license' id='credentials'>
        <div className='cx-container'>
          <div className='cx-license-copy'>
            <h2>{t('Company credentials')}</h2>
            <h3>{t('Value-added telecommunications license')}</h3>
            <dl>
              <div>
                <dt>{t('Registered company')}</dt>
                <dd>{t('Zhejiang Chaoxinyun Computing Co., Ltd.')}</dd>
              </div>
              <div>
                <dt>{t('License number')}</dt>
                <dd>B1-20233024</dd>
              </div>
              <div>
                <dt>{t('License validity')}</dt>
                <dd>
                  <time dateTime='2023-07-07'>2023.07.07</time> –{' '}
                  <time dateTime='2028-07-07'>2028.07.07</time>
                </dd>
              </div>
              <div>
                <dt>{t('Internet data center services')}</dt>
                <dd>
                  {t(
                    'Beijing, Tianjin, Dalian, Shanghai, Nanjing, Hangzhou, Wuhan, Shenzhen, Chongqing and Chengdu'
                  )}
                </dd>
              </div>
              <div>
                <dt>{t('Nationwide licenses')}</dt>
                <dd>
                  {t(
                    'Content delivery networks, domestic Internet VPNs and Internet access services'
                  )}
                </dd>
              </div>
            </dl>
          </div>
          <a
            className='cx-license-preview'
            href='/cxy/company/telecom-permit.jpg'
            target='_blank'
            rel='noopener noreferrer'
          >
            <img
              src='/cxy/company/telecom-permit.jpg'
              loading='lazy'
              alt={t('Value-added telecommunications license')}
              width='969'
              height='1319'
            />
            <span>
              {t('View original license')} <ExternalLink size={15} />
            </span>
          </a>
        </div>
      </section>
    </div>
  )
}
