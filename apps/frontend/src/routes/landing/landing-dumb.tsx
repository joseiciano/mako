import {
  LANDING_HEADER_LINKS,
  PublicFooter,
  PublicHeader,
} from '#/components/public-layout'
import { ClosingSection } from './closing-section'
import { FaqSection } from './faq-section'
import { FormatsSection } from './formats-section'
import { HeroSection } from './hero-section'
import { InterviewersSection } from './interviewers-section'
import { PricingSection, type PricingSectionProps } from './pricing-section'
import { ReportSection } from './report-section'
import { TypesSection } from './types-section'

export type LandingDumbProps = PricingSectionProps

export function LandingDumb(props: LandingDumbProps) {
  return (
    <div className="flex min-h-screen flex-col bg-ground text-ink">
      <PublicHeader links={LANDING_HEADER_LINKS} showSignUp />
      <main>
        <HeroSection />
        <TypesSection />
        <FormatsSection />
        <ReportSection />
        <PricingSection packs={props.packs} plans={props.plans} />
        <InterviewersSection />
        <FaqSection />
        <ClosingSection />
      </main>
      <PublicFooter />
    </div>
  )
}
