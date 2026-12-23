import { Link } from '@tanstack/react-router'
import {
  LegalList,
  LegalPage,
  LegalParagraph,
  LegalSection,
} from './legal-page'

export function TermsPage() {
  return (
    <LegalPage
      title="Terms and conditions"
      otherLink={{ kind: 'route', label: 'Privacy policy', to: '/privacy' }}
    >
      <LegalSection title="Using Mako">
        <LegalParagraph>
          By creating an account you agree to these terms and to our{' '}
          <Link
            to="/privacy"
            className="text-ink underline decoration-line-strong underline-offset-[3px] hover:text-accent"
          >
            Privacy policy
          </Link>
          . You must be at least [MINIMUM AGE] and provide accurate
          information. Keep your password private; you are responsible for
          activity on your account.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Credits and payments">
        <LegalList>
          <li>
            Credits are bought in advance and spent when you book a session.
          </li>
          <li>
            If you cancel at least [N] hours before the start, the credits
            return to your balance. Later cancellations and no-shows are not
            refunded.
          </li>
          <li>If an interviewer cancels, you get your credits back.</li>
          <li>
            Unused credits expire after [N] months. Credits have no cash value.
          </li>
          <li>Payments are processed by Stripe.</li>
        </LegalList>
      </LegalSection>
      <LegalSection title="Sessions and conduct">
        <LegalParagraph>
          Be respectful and keep sessions to interview practice. Do not harass,
          discriminate, share illegal content or attempt to disrupt the
          service. We may remove accounts that break these rules.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Recordings">
        <LegalParagraph>
          Sessions may be recorded to produce feedback. By joining a session you
          consent to recording. Do not share a recording of another person
          without their permission.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Interviewers">
        <LegalParagraph>
          Verified interviewers are independent users, not Mako employees.
          Verification confirms the information submitted at the time of
          review. It is not a guarantee of interviewing skill or of any hiring
          outcome.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Feedback and AI output">
        <LegalParagraph>
          Reports and AI feedback are for practice. We do not promise any result
          in a real interview or job search.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Your content">
        <LegalParagraph>
          You keep ownership of what you create. You give Mako a licence to
          store and process it to run the service and generate your feedback.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Liability and disputes">
        <LegalParagraph>
          The service is provided as is. To the extent the law allows, our
          liability is limited to the amount you paid in the previous [N]
          months. These terms follow the laws of [JURISDICTION].
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Contact">
        <LegalParagraph>[COMPANY LEGAL NAME], [ADDRESS], [SUPPORT EMAIL].</LegalParagraph>
      </LegalSection>
    </LegalPage>
  )
}
