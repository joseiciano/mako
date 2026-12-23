import type { ReactNode } from 'react'
import { CARD_CLASS, CARD_TITLE_CLASS, H2_CLASS, SECTION_CLASS } from './landing-classes'

type CardGridSectionProps = {
  id?: string
  title: string
  children: ReactNode
}

type LandingCardProps = {
  title: string
  body: string
  tag?: string
  tagStyle?: 'plain' | 'badge'
}

export function CardGridSection(props: CardGridSectionProps) {
  return (
    <section id={props.id} className={SECTION_CLASS}>
      <h2 className={`${H2_CLASS} mb-7`}>{props.title}</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-3">
        {props.children}
      </div>
    </section>
  )
}

export function LandingCard(props: LandingCardProps) {
  const { title, body, tag, tagStyle = 'plain' } = props
  const tagClass =
    tagStyle === 'badge'
      ? 'self-start rounded border border-line bg-ground px-2 py-1 text-xs font-medium text-ink'
      : 'text-xs font-medium text-muted'

  return (
    <div className={CARD_CLASS}>
      {tag ? <span className={tagClass}>{tag}</span> : null}
      <h3 className={CARD_TITLE_CLASS}>{title}</h3>
      <p className="flex-1 leading-[1.6] text-muted">{body}</p>
    </div>
  )
}
