import { Link } from '@tanstack/react-router'
import { PRIMARY_CTA_CLASS, SECTION_CLASS } from './landing-classes'

export function HeroSection() {
  return (
    <section
      className={`${SECTION_CLASS} flex flex-wrap items-end justify-between gap-x-12 gap-y-7 pb-14 pt-16`}
    >
      <div className="flex min-w-0 flex-[1_1_560px] flex-col gap-5">
        <span className="text-[13px] font-medium uppercase tracking-[0.08em] text-muted">
          next-level interview prep
        </span>
        <h1 className="text-[clamp(36px,5.4vw,76px)] font-extrabold leading-[0.98] tracking-[-0.05em] [text-wrap:balance]">
          Interviews have changed.
          <br />
          Be ready for any.
        </h1>
      </div>
      <div className="flex max-w-[440px] flex-[1_1_320px] flex-col gap-[22px]">
        <p className="text-lg leading-[1.55] text-muted [text-wrap:pretty]">
          Practice different kinds of mock interviews, get results and feedback
          on your specific needs. Whether it&apos;s with another engineer or our
          custom-built reviewer system, we make sure to have you be the best you
          can be.
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link
            to="/register"
            className={`${PRIMARY_CTA_CLASS} min-h-[52px] px-[26px] text-base`}
          >
            Start with a free mock
          </Link>
          <a
            href="#report"
            className="inline-flex min-h-11 items-center font-semibold underline decoration-line-strong underline-offset-[3px] hover:text-accent"
          >
            See a sample report
          </a>
        </div>
      </div>
    </section>
  )
}
