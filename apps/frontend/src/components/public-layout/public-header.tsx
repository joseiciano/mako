import { Link } from '@tanstack/react-router'

export type PublicHeaderLink =
  | { kind: 'route'; label: string; to: '/privacy' | '/terms' }
  | { kind: 'anchor'; label: string; href: `#${string}` }

export type PublicHeaderProps = {
  links?: readonly PublicHeaderLink[]
  showSignUp?: boolean
}

const NAV_LINK_CLASS =
  'inline-flex min-h-11 items-center text-muted no-underline transition-colors duration-150 hover:text-accent'

export const LANDING_HEADER_LINKS: readonly PublicHeaderLink[] = [
  { kind: 'anchor', label: 'How it works', href: '#how' },
  { kind: 'anchor', label: 'Pricing', href: '#pricing' },
  { kind: 'anchor', label: 'For interviewers', href: '#interviewers' },
  { kind: 'anchor', label: 'FAQ', href: '#faq' },
]

function renderLink(link: PublicHeaderLink) {
  if (link.kind === 'anchor') {
    return (
      <a
        key={link.href}
        href={link.href}
        className={`${NAV_LINK_CLASS} phone:hidden`}
      >
        {link.label}
      </a>
    )
  }

  return (
    <Link key={link.to} to={link.to} className={NAV_LINK_CLASS}>
      {link.label}
    </Link>
  )
}

export function PublicHeader(props: PublicHeaderProps) {
  const { links = [], showSignUp = false } = props

  return (
    <header className="border-b border-line">
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-8 py-3 phone:px-5">
      <Link
        to="/"
        className="inline-flex min-h-11 items-center text-2xl font-extrabold tracking-[-0.04em] text-ink no-underline"
      >
        Mako
      </Link>
      <nav
        aria-label="Primary"
        className="flex flex-wrap items-center gap-x-6 text-[15px]"
      >
        {links.map(renderLink)}
        <Link
          to="/login"
          className="inline-flex min-h-11 items-center px-1 font-semibold text-ink no-underline transition-colors duration-150 hover:text-accent"
        >
          Log in
        </Link>
        {showSignUp ? (
          <Link
            to="/register"
            className="inline-flex min-h-11 items-center rounded-control border border-line-strong px-[18px] font-semibold text-ink no-underline transition-colors duration-150 hover:text-accent"
          >
            Sign up
          </Link>
        ) : null}
      </nav>
      </div>
    </header>
  )
}
