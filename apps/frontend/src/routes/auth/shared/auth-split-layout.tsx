import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'

export type AuthSplitLayoutProps = {
  panel: ReactNode
  children: ReactNode
}

const LOGO_CLASS =
  'min-h-11 items-center self-start text-2xl font-extrabold tracking-[-0.04em] text-ink no-underline hover:text-accent'

export function AuthSplitLayout(props: AuthSplitLayoutProps) {
  return (
    <div className="flex min-h-screen flex-wrap bg-ground text-ink">
      <main className="flex min-w-0 flex-[1_1_520px] items-center justify-center px-5 py-12">
        <div className="flex w-full max-w-[400px] flex-col gap-6">
          <Link to="/" className={`${LOGO_CLASS} hidden phone:inline-flex`}>
            Mako
          </Link>
          {props.children}
        </div>
      </main>
      <aside
        aria-label="About Mako"
        className="order-first flex min-w-0 flex-[1_1_480px] flex-col justify-between gap-9 border-r border-line bg-surface px-[clamp(20px,4vw,56px)] py-7 phone:order-none phone:border-t phone:border-r-0"
      >
        <Link to="/" className={`${LOGO_CLASS} inline-flex phone:hidden`}>
          Mako
        </Link>
        {props.panel}
      </aside>
    </div>
  )
}
