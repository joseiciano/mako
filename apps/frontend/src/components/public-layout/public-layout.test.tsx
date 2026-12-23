import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LANDING_HEADER_LINKS, PublicFooter, PublicHeader } from './index'

vi.mock('@tanstack/react-router', function mockTanstackRouter() {
  return {
    Link: function Link(props: {
      children: ReactNode
      className?: string
      to: string
    }) {
      return (
        <a href={props.to} className={props.className}>
          {props.children}
        </a>
      )
    },
  }
})

function hrefs(html: string): string[] {
  return Array.from(html.matchAll(/href="([^"]+)"/g), function pick(match) {
    return match[1]
  })
}

describe('PublicHeader', function () {
  it('links the logo home and offers Log in and Sign up', function () {
    const html = renderToString(<PublicHeader showSignUp />)

    expect(hrefs(html)).toEqual(['/', '/login', '/register'])
    expect(html).toContain('Log in')
    expect(html).toContain('Sign up')
  })

  it('omits Sign up on the legal variant and shows the other legal page', function () {
    const html = renderToString(
      <PublicHeader
        links={[{ kind: 'route', label: 'Terms and conditions', to: '/terms' }]}
      />,
    )

    expect(hrefs(html)).toEqual(['/', '/terms', '/login'])
    expect(html).not.toContain('Sign up')
  })

  it('hides in-page anchors at phone width but keeps them in the markup', function () {
    const html = renderToString(
      <PublicHeader links={LANDING_HEADER_LINKS} showSignUp />,
    )

    expect(hrefs(html)).toEqual([
      '/',
      '#how',
      '#pricing',
      '#interviewers',
      '#faq',
      '/login',
      '/register',
    ])
    const anchors = html.match(/<a [^>]*href="#[^>]*>/g) ?? []
    expect(anchors).toHaveLength(4)
    for (const anchor of anchors) {
      expect(anchor).toContain('phone:hidden')
    }
    expect(html).toContain('<header')
    expect(html).toContain('<nav')
  })

  it('keeps every link at least 44px tall', function () {
    const html = renderToString(<PublicHeader showSignUp />)
    const links = html.match(/<a [^>]*>/g) ?? []

    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link).toContain('min-h-11')
    }
  })
})

describe('PublicFooter', function () {
  it('links Privacy policy and Terms and conditions inside a footer', function () {
    const html = renderToString(<PublicFooter />)

    expect(html).toContain('<footer')
    expect(hrefs(html)).toEqual(['/privacy', '/terms'])
    expect(html).toContain('Privacy policy')
    expect(html).toContain('Terms and conditions')
  })
})
