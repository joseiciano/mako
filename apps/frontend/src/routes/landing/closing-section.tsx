import { Link } from '@tanstack/react-router'
import { PRIMARY_CTA_CLASS, SECTION_CLASS } from './landing-classes'

export function ClosingSection() {
  return (
    <section className={SECTION_CLASS}>
      <div className="flex flex-wrap items-center justify-between gap-x-10 gap-y-6 rounded-[14px] border border-line bg-surface p-[clamp(28px,5vw,64px)]">
        <h2 className="flex-[1_1_360px] text-center text-[clamp(32px,5vw,64px)] font-extrabold leading-[0.98] tracking-[-0.05em] [text-wrap:balance]">
          Get Started Today!
        </h2>
        <Link
          to="/register"
          className={`${PRIMARY_CTA_CLASS} min-h-14 px-[26px] text-[17px]`}
        >
          Create a free account
        </Link>
      </div>
    </section>
  )
}
