import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LoginPracticePanel } from './login-practice-panel'

vi.mock('@tanstack/react-router', function mockTanstackRouter() {
  return {
    Link: function Link(props: { children: ReactNode; to: string }) {
      const { children, to, ...anchorProps } = props
      return (
        <a href={to} {...anchorProps}>
          {children}
        </a>
      )
    },
  }
})

describe('LoginPracticePanel', function () {
  it('lists the three practice formats', function () {
    render(<LoginPracticePanel />)

    const items = screen.getAllByRole('listitem').map(function text(item) {
      return item.textContent
    })

    expect(items).toEqual([
      'Peer mocks with other engineers',
      'AI interviewer, any time',
      'Sessions with verified interviewers',
    ])
  })

  it('links to the privacy policy and terms', function () {
    render(<LoginPracticePanel />)

    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      '/privacy',
    )
    expect(
      screen.getByRole('link', { name: 'Terms and conditions' }),
    ).toHaveAttribute('href', '/terms')
  })

  it('shows no account data', function () {
    const { container } = render(<LoginPracticePanel />)

    expect(container.textContent).not.toMatch(/@/)
    expect(container.textContent).not.toMatch(/\d/)
  })
})
