import { CardGridSection, LandingCard } from './landing-card-grid'

const FORMATS = [
  {
    title: 'Peer mock',
    tag: 'First one free',
    body: "Schedule an interview with any peer on our service. We'll make sure you both get the best out of your time to practice.",
  },
  {
    title: 'AI interviewer',
    tag: 'First one free',
    body: 'Schedule an interview at any time with our custom-built AI reviewer. Run an interview and see how you stack up.',
  },
  {
    title: 'Verified interviewer',
    tag: undefined,
    body: 'Schedule interviews run by our verified engineers. Get practice with a verified FAANG engineer today!',
  },
]

export function FormatsSection() {
  return (
    <CardGridSection id="formats" title="Be ready with our mocks">
      {FORMATS.map(function renderFormat(format) {
        return <LandingCard key={format.title} tagStyle="badge" {...format} />
      })}
    </CardGridSection>
  )
}
