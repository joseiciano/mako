import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { SignupPerksPanel } from './signup-perks-panel'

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

describe('SignupPerksPanel', function () {
  it('lists the three perks and links to privacy and terms', function () {
    render(<SignupPerksPanel />)

    expect(
      screen.getAllByRole('listitem').map(function text(item) {
        return item.textContent
      }),
    ).toEqual([
      '1 free peer mock',
      '1 free AI mock',
      'A scored report after each session',
    ])
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      '/privacy',
    )
    expect(
      screen.getByRole('link', { name: 'Terms and conditions' }),
    ).toHaveAttribute('href', '/terms')
  })
})
