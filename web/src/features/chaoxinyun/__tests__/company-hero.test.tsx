import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentType } from 'react'
import { expect, it, vi } from 'vitest'

import { AboutPage } from '../business'
import { Hero } from '../home'

vi.mock('../index', () => ({
  Portal: ({ reader: Reader }: { reader: ComponentType }) => <Reader />,
}))
vi.mock('@/hooks/use-api-origin', () => ({
  useAPIOrigin: () => 'https://chaoxinyun.com',
}))

it('crossfades in place and exposes just one interactive scene at a time', () => {
  const { container } = render(<Hero />)
  const next = screen.getByRole('button', { name: 'Next slide' })
  const scenes = container.querySelectorAll('.cx-scene')
  expect(scenes).toHaveLength(3)
  for (const index of [0, 1, 2, 0]) {
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1 }).closest('.cx-scene')).toBe(
      scenes[index]
    )
    expect(
      container.querySelectorAll('.cx-scene[inert][aria-hidden="true"]')
    ).toHaveLength(2)
    fireEvent.click(next)
  }
})
it('publishes the supplied company profile, scenes and original telecom permit', () => {
  const { container } = render(<AboutPage />)
  expect(container.querySelector('.cx-business.cx-company')).toBeNull()
  expect(container.querySelector('.cx-company-profile')).toBeInTheDocument()
  expect(container.textContent).toMatch(/2022/)
  expect(container.textContent).toContain('150+')
  expect(container.textContent).toMatch(/10\s*Tbps/)
  expect(container.textContent).toContain('B1-20233024')
  expect(container.textContent).toContain('2028')
  expect(
    container.querySelector('header img[src="/cxy/company/reception.webp"]')
  ).toHaveAttribute('fetchpriority', 'high')
  expect(container.querySelectorAll('#company img')).toHaveLength(1)
  expect(container.querySelector('#company img')).toHaveAttribute(
    'src',
    '/cxy/company/team.webp'
  )
  expect(container.querySelector('figcaption')).toBeNull()
  expect(container.querySelector('.cx-company-scenes')).toBeNull()
  expect(
    container.querySelector(
      'img[src*="entry.webp"],img[src*="campus.webp"],img[src*="workplace.webp"]'
    )
  ).toBeNull()
  const license = container.querySelector('#credentials')
  expect(license).not.toHaveTextContent(
    /Beijing|北京|Nationwide licenses|全国业务范围/
  )
  expect(license).toHaveTextContent('B1-20233024')
  expect(
    license?.querySelector('time[datetime="2028-07-07"]')
  ).toBeInTheDocument()
  expect(
    license?.querySelector('a[href="/cxy/company/telecom-permit.jpg"]')
  ).toHaveAttribute('target', '_blank')
})
