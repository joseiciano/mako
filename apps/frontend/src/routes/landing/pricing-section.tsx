import { Link } from '@tanstack/react-router'
import {
  BODY_CLASS,
  CARD_CLASS,
  H2_CLASS,
  PRIMARY_CTA_CLASS,
  SECTION_CLASS,
} from './landing-classes'

export type PricingPackRow = {
  id: string
  title: string
  price: string
  detail: string
}

export type PricingPlanRow = {
  id: string
  name: string
  price: string
  period: string
  detail: string
}

export type PricingSectionProps = {
  packs: readonly PricingPackRow[]
  plans: readonly PricingPlanRow[]
}

const GROUP_HEADING_CLASS =
  'mb-3 text-xs font-medium uppercase tracking-[0.08em] text-muted'
const PRICE_CLASS = 'text-[22px] leading-[normal] font-bold tabular-nums'
const DETAIL_CLASS = 'text-sm leading-[normal] font-medium tabular-nums text-muted'

function PackCard(props: PricingPackRow) {
  return (
    <div className={CARD_CLASS}>
      <span className="text-[32px] leading-[normal] font-bold tracking-[-0.04em] tabular-nums">
        {props.title}
      </span>
      <span className={PRICE_CLASS}>{props.price}</span>
      <span className={DETAIL_CLASS}>{props.detail}</span>
    </div>
  )
}

function PlanCard(props: PricingPlanRow) {
  return (
    <div className={CARD_CLASS}>
      <span className="text-[32px] leading-[normal] font-bold tracking-[-0.04em]">
        {props.name}
      </span>
      <span className={PRICE_CLASS}>
        {props.price}
        <span className="text-[15px] font-medium text-muted"> {props.period}</span>
      </span>
      <span className={DETAIL_CLASS}>{props.detail}</span>
    </div>
  )
}

export function PricingSection(props: PricingSectionProps) {
  const { packs, plans } = props

  return (
    <section id="pricing" className={SECTION_CLASS}>
      <div className="mb-7 flex max-w-[640px] flex-col gap-3">
        <h2 className={H2_CLASS}>Payment Tiers</h2>
        <p className={BODY_CLASS}>
          Every session costs 1 credit. Buy a pack when you need it, or
          subscribe for credits every month. New accounts get one free peer
          mock and one free AI mock.
        </p>
      </div>
      {packs.length > 0 ? (
        <div>
          <h3 className={GROUP_HEADING_CLASS}>Credit packs</h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-3">
            {packs.map(function renderPack(pack) {
              return <PackCard key={pack.id} {...pack} />
            })}
          </div>
        </div>
      ) : null}
      {plans.length > 0 ? (
        <div className="mt-7">
          <h3 className={GROUP_HEADING_CLASS}>Monthly plans</h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-3">
            {plans.map(function renderPlan(plan) {
              return <PlanCard key={plan.id} {...plan} />
            })}
          </div>
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <Link
          to="/register"
          className={`${PRIMARY_CTA_CLASS} min-h-[52px] px-[26px] text-base`}
        >
          Start with a free mock
        </Link>
      </div>
    </section>
  )
}
