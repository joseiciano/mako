import { Link } from '@tanstack/react-router'

export const SIGNUP_PERKS: readonly string[] = [
  '1 free peer mock',
  '1 free AI mock',
  'A scored report after each session',
]

const LEGAL_LINK_CLASS =
  'inline-flex min-h-11 items-center text-muted hover:text-accent'

export function SignupPerksPanel() {
  return (
    <>
      <div className="flex w-full max-w-[480px] flex-col gap-4">
        <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-muted">
          Your new account includes
        </h2>
        <ul className="border-t border-line">
          {SIGNUP_PERKS.map(function renderPerk(perk) {
            return (
              <li
                key={perk}
                className="flex items-center gap-3.5 border-b border-line py-[18px] text-xl font-bold tracking-[-0.02em]"
              >
                <span
                  aria-hidden="true"
                  className="size-2 flex-none rounded-full bg-ink"
                />
                {perk}
              </li>
            )
          })}
        </ul>
      </div>
      <nav aria-label="Legal" className="flex flex-wrap gap-x-6 text-sm">
        <Link to="/privacy" className={LEGAL_LINK_CLASS}>
          Privacy policy
        </Link>
        <Link to="/terms" className={LEGAL_LINK_CLASS}>
          Terms and conditions
        </Link>
      </nav>
    </>
  )
}
