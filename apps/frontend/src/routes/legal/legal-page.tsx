import type { ReactNode } from 'react'
import {
  PublicFooter,
  PublicHeader,
  type PublicHeaderLink,
} from '#/components/public-layout'

type LegalPageProps = {
  title: string
  otherLink: PublicHeaderLink
  children: ReactNode
}

type LegalSectionProps = {
  title: string
  children: ReactNode
}

export function LegalSection(props: LegalSectionProps) {
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-7">
      <h2 className="text-[22px] font-bold tracking-[-0.02em] text-ink [text-wrap:balance]">
        {props.title}
      </h2>
      {props.children}
    </section>
  )
}

export function LegalParagraph(props: { children: ReactNode }) {
  return (
    <p className="text-base leading-[1.65] text-muted [text-wrap:pretty]">
      {props.children}
    </p>
  )
}

export function LegalList(props: { children: ReactNode }) {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-base leading-[1.65] text-muted marker:text-muted [text-wrap:pretty]">
      {props.children}
    </ul>
  )
}

export function LegalPage(props: LegalPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-ground text-ink">
      <PublicHeader links={[props.otherLink]} />
      <main className="mx-auto flex w-full max-w-[760px] flex-col gap-7 px-5 pb-24 pt-16">
        <div className="flex flex-col gap-3.5 pb-3">
          <span className="text-xs font-medium uppercase tracking-[0.08em] text-muted">
            Legal
          </span>
          <h1 className="text-[clamp(36px,5vw,56px)] font-extrabold leading-none tracking-[-0.05em] [text-wrap:balance]">
            {props.title}
          </h1>
          <p className="text-base leading-[1.65] text-muted">
            Effective [EFFECTIVE DATE]. Draft for legal review.
          </p>
        </div>
        {props.children}
      </main>
      <PublicFooter />
    </div>
  )
}
