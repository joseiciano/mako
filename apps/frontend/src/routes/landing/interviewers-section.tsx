import { Link } from '@tanstack/react-router'
import {
  BODY_CLASS,
  H2_CLASS,
  OUTLINE_CTA_CLASS,
  SECTION_CLASS,
} from './landing-classes'

const PERKS = [
  'Application reviewed by hand',
  '60-minute system design slots',
  'You set the schedule',
  'Claimed first come, first served',
]

export function InterviewersSection() {
  return (
    <section id="interviewers" className={SECTION_CLASS}>
      <div className="flex flex-wrap items-center gap-x-14 gap-y-8 rounded-[14px] border border-line bg-surface p-[clamp(24px,4vw,48px)]">
        <div className="flex flex-[1_1_360px] flex-col items-start gap-4">
          <h2 className={H2_CLASS}>Interview engineers? Get verified.</h2>
          <p className={`${BODY_CLASS} max-w-[480px]`}>
            Create an account today and apply to be a verified engineer. This
            comes with extra perks and allows others to schedule interviews
            with you.
          </p>
          <Link to="/register" className={OUTLINE_CTA_CLASS}>
            Apply to interview
          </Link>
        </div>
        <ul className="m-0 min-w-0 flex-[1_1_320px] list-none border-t border-line p-0">
          {PERKS.map(function renderPerk(perk) {
            return (
              <li
                key={perk}
                className="border-b border-line py-4 text-[17px] font-medium"
              >
                {perk}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
