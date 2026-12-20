import { ArrowDown, ArrowUpRight, ExternalLink } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function Company() {
  const { t } = useTranslation()
  return (
    <div className='cx-business cx-company-profile'>
      <header className='cx-company-hero'>
        <img
          src='/cxy/company/reception.webp'
          width='2022'
          height='778'
          alt={t('Chaoxinyun reception and company sign')}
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
            className='cx-company-anchors'
            aria-label={t('Company information')}
          >
            <a href='#company'>
              {t('Our company')} <ArrowDown size={15} aria-hidden='true' />
            </a>
            <a href='#credentials'>
              {t('Company credentials')}{' '}
              <ArrowDown size={15} aria-hidden='true' />
            </a>
          </nav>
        </div>
      </header>
      <dl className='cx-container cx-company-figures'>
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
        <div>
          <dt>{t('Team size')}</dt>
          <dd>
            100<span>+</span>
          </dd>
        </div>
        <div>
          <dt>{t('Share of technical staff')}</dt>
          <dd>
            70%<span>+</span>
          </dd>
        </div>
      </dl>
      <section
        className='cx-container cx-company-story'
        id='company'
        aria-labelledby='company-title'
      >
        <div className='cx-company-intro'>
          <h2 id='company-title'>{t('Our company')}</h2>
          <p>
            {t(
              'Founded in 2022, Chaoxinyun is based in Jiaxing, Zhejiang, with branches in Shanghai, Hangzhou and Huzhou. We provide edge computing, cloud security, data center and AI services.'
            )}
          </p>
          <p>
            {t(
              'We partner with China Telecom, China Unicom and China Mobile to operate edge nodes across China. Our platform coordinates computing, storage and network resources across these locations.'
            )}
          </p>
          <p>
            {t(
              'Our customers include Alibaba, Tencent and Huawei. We provide cloud services and integrated solutions for gaming, e-commerce, logistics, video, Internet and financial services.'
            )}
          </p>
          <p>
            {t(
              'Our virtualization, networking, storage and cloud security specialists monitor the data centers and respond to incidents 24 hours a day.'
            )}
          </p>
          <nav
            className='cx-company-links'
            aria-label={t('Our services')}
            id='services'
          >
            <a href='/market'>
              {t('Model API')} <ArrowUpRight size={15} aria-hidden='true' />
            </a>
            <a href='/servers'>
              {t('Server rental and colocation')}{' '}
              <ArrowUpRight size={15} aria-hidden='true' />
            </a>
            <a href='/cdn'>
              {t('CDN acceleration')}{' '}
              <ArrowUpRight size={15} aria-hidden='true' />
            </a>
          </nav>
        </div>
        <img
          className='cx-company-team'
          src='/cxy/company/team.webp'
          alt={t('Engineers reviewing server and network activity')}
          width='1448'
          height='1086'
          loading='lazy'
          decoding='async'
        />
      </section>
      <section
        className='cx-container cx-company-credentials'
        id='credentials'
        aria-label={t('Company credentials')}
      >
        <div className='cx-license-summary'>
          <img
            src='/cxy/company/telecom-permit.jpg'
            width='969'
            height='1319'
            loading='lazy'
            alt=''
          />
          <div className='cx-license-holder'>
            <h2>{t('Value-added telecommunications license')}</h2>
            <p>{t('Zhejiang Chaoxinyun Computing Co., Ltd.')}</p>
          </div>
          <dl>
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
          </dl>
          <a
            href='/cxy/company/telecom-permit.jpg'
            target='_blank'
            rel='noopener noreferrer'
          >
            {t('View original license')}{' '}
            <ExternalLink size={15} aria-hidden='true' />
          </a>
        </div>
      </section>
    </div>
  )
}
