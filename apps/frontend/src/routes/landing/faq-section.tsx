import { H2_CLASS, SECTION_CLASS } from './landing-classes'

const FAQ_ITEMS = [
  {
    question: 'Is it free to try?',
    answer:
      'Yes. New accounts get one free peer mock and one free AI mock. After that, each session costs 1 credit.',
  },
  {
    question: 'Do I need a subscription?',
    answer:
      'No. Buy a pack of 5, 10 or 20 credits when you need more sessions, or subscribe to a monthly plan for 4 or 12 credits a month.',
  },
  {
    question: 'Will the other person know who I am?',
    answer: 'No. In a peer session you both see anonymous names.',
  },
  {
    question: 'What is in the report?',
    answer:
      'An overall score from 0 to 100, scores for communication, problem solving and technical depth, strengths and improvements tied to moments in the session, the transcript and whiteboard captures.',
  },
  {
    question: 'How long do you keep recordings?',
    answer: 'Recordings and whiteboard screenshots are deleted after 30 days.',
  },
  {
    question: 'Who are the verified interviewers?',
    answer:
      'Engineers who applied with their work history and passed a manual review.',
  },
]

export function FaqSection() {
  return (
    <section
      id="faq"
      className={`${SECTION_CLASS} flex flex-wrap gap-x-14 gap-y-8`}
    >
      <div className="flex max-w-[380px] flex-[1_1_280px] flex-col gap-4">
        <h2 className={H2_CLASS}>Common questions</h2>
      </div>
      <div className="min-w-0 flex-[2_1_520px] border-b border-line">
        {FAQ_ITEMS.map(function renderItem(item) {
          return (
            <details key={item.question} className="group border-t border-line">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-[18px] text-lg font-semibold tracking-[-0.01em] after:text-[22px] after:font-medium after:text-muted after:content-['+'] group-open:after:text-accent group-open:after:content-['−'] [&::-webkit-details-marker]:hidden">
                {item.question}
              </summary>
              <p className="max-w-[640px] pb-[22px] leading-[1.6] text-muted">
                {item.answer}
              </p>
            </details>
          )
        })}
      </div>
    </section>
  )
}
