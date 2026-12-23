import {
  LegalList,
  LegalPage,
  LegalParagraph,
  LegalSection,
} from './legal-page'

export function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      otherLink={{ kind: 'route', label: 'Terms and conditions', to: '/terms' }}
    >
      <LegalSection title="What we collect">
        <LegalList>
          <li>Account details: name, email address and a hashed password.</li>
          <li>
            Interview content: audio and video recordings, screenshots and the
            diagrams you draw in a session.
          </li>
          <li>Scheduling data: bookings, availability and cancellations.</li>
          <li>
            Payment records: credit purchases. Card details go to our payment
            processor, Stripe, and never reach our servers.
          </li>
          <li>
            Interviewer applications: employment history and verification
            documents, for people who apply to interview.
          </li>
        </LegalList>
      </LegalSection>
      <LegalSection title="How we use it">
        <LegalParagraph>
          We use your data to run sessions, produce written feedback, schedule
          and bill interviews, review interviewer applications, and keep the
          service secure. AI feedback is generated from session content by [AI
          PROVIDER].
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Recordings and screenshots">
        <LegalParagraph>
          Recordings and screenshots are stored in private cloud storage and
          deleted automatically 30 days after the session. Reports stay in your
          account until you delete it.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Who we share it with">
        <LegalParagraph>
          The other participant in a session sees what you share in that
          session. Service providers process data for us: [HOSTING], Stripe for
          payments, [EMAIL PROVIDER] for email and [AI PROVIDER] for feedback.
          We do not sell personal data.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Your choices">
        <LegalParagraph>
          You can access, correct, export or delete your data by emailing
          [SUPPORT EMAIL]. Where required by law, you can also object to or
          restrict processing.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Security and retention">
        <LegalParagraph>
          We encrypt data in transit and limit staff access. We keep account
          data while your account is open and delete or anonymise it within [N]
          days of closure, except records we must keep for tax or legal
          reasons.
        </LegalParagraph>
      </LegalSection>
      <LegalSection title="Children">
        <LegalParagraph>Mako is not for anyone under [MINIMUM AGE].</LegalParagraph>
      </LegalSection>
      <LegalSection title="Changes and contact">
        <LegalParagraph>
          We will post changes here and email you about material ones.
          Questions: [COMPANY LEGAL NAME], [ADDRESS], [SUPPORT EMAIL].
        </LegalParagraph>
      </LegalSection>
    </LegalPage>
  )
}
