import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AuthSplitLayout } from './auth-split-layout'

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

describe('AuthSplitLayout', function () {
  it('puts the form in the main landmark and the panel in a separate aside', function () {
    render(
      <AuthSplitLayout panel={<p>panel content</p>}>
        <h1>form content</h1>
      </AuthSplitLayout>,
    )

    const main = screen.getByRole('main')
    const aside = screen.getByRole('complementary')

    expect(main).toHaveTextContent('form content')
    expect(main).not.toHaveTextContent('panel content')
    expect(aside).toHaveTextContent('panel content')
  })

  it('keeps the form before the panel in document order so tab order starts at the form', function () {
    render(
      <AuthSplitLayout panel={<p>panel content</p>}>
        <h1>form content</h1>
      </AuthSplitLayout>,
    )

    const form = screen.getByText('form content')
    const panel = screen.getByText('panel content')

    expect(
      form.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })
})
