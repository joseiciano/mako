import { CardGridSection, LandingCard } from './landing-card-grid'

const INTERVIEW_TYPES = [
  {
    title: 'System design',
    body: 'Design a system out loud: scope, data model, scaling, trade-offs.',
  },
  {
    title: 'Coding',
    body: 'Solve a problem while you explain your approach to another engineer.',
  },
  {
    title: 'Behavioral',
    body: 'Answer questions about past work and get feedback on how you tell it.',
  },
]

export function TypesSection() {
  return (
    <CardGridSection id="how" title="What are you preparing for?">
      {INTERVIEW_TYPES.map(function renderType(type) {
        return <LandingCard key={type.title} tag="60 MIN" {...type} />
      })}
    </CardGridSection>
  )
}
