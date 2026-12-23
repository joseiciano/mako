import { Link } from '@tanstack/react-router'

const FOOTER_LINK_CLASS =
  'inline-flex min-h-11 items-center text-muted transition-colors duration-150 hover:text-accent'

export function PublicFooter() {
  return (
    <footer className="mt-auto border-t border-line">
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-x-8 gap-y-2 px-8 py-5 text-sm text-muted phone:px-5">
        <span className="text-lg font-extrabold tracking-[-0.04em] text-ink">
          Mako
        </span>
        <nav aria-label="Legal" className="flex flex-wrap gap-x-6">
          <Link
            to="/privacy"
            className={FOOTER_LINK_CLASS}
            activeProps={{ className: `${FOOTER_LINK_CLASS} !text-ink` }}
          >
            Privacy policy
          </Link>
          <Link
            to="/terms"
            className={FOOTER_LINK_CLASS}
            activeProps={{ className: `${FOOTER_LINK_CLASS} !text-ink` }}
          >
            Terms and conditions
          </Link>
        </nav>
      </div>
    </footer>
  )
}
