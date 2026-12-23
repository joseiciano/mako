import { Link } from '@tanstack/react-router'

export const PRACTICE_FORMATS: readonly string[] = [
  'Peer mocks with other engineers',
  'AI interviewer, any time',
  'Sessions with verified interviewers',
]

const LEGAL_LINK_CLASS =
  'inline-flex min-h-11 items-center text-muted hover:text-accent'

export function LoginPracticePanel() {
  return (
    <>
      <div className="flex w-full max-w-[480px] flex-col gap-4">
        <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-muted">
          Three ways to practice
        </h2>
        <ul className="border-t border-line">
          {PRACTICE_FORMATS.map(function renderFormat(format) {
            return (
              <li
                key={format}
                className="flex items-center gap-3.5 border-b border-line py-[18px] text-xl font-bold tracking-[-0.02em]"
              >
                <span
                  aria-hidden="true"
                  className="size-2 flex-none rounded-full bg-ink"
                />
                {format}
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
