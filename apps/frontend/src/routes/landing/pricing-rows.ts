import type {
  CatalogItem,
  CreditPackItem,
  SubscriptionPlanItem,
} from '@mako/shared'
import type { PricingPackRow, PricingPlanRow } from './pricing-section'

const USD_WHOLE = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const USD_CENTS = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
})

function formatPrice(amountCents: number): string {
  const formatter = amountCents % 100 === 0 ? USD_WHOLE : USD_CENTS

  return formatter.format(amountCents / 100)
}

function formatPerSession(amountCents: number, credits: number): string {
  return `${USD_CENTS.format(amountCents / 100 / credits)} per session`
}

function isPack(item: CatalogItem): item is CreditPackItem {
  return item.kind === 'credit_pack'
}

function isPlan(item: CatalogItem): item is SubscriptionPlanItem {
  return item.kind === 'subscription_plan'
}

function toPackRow(pack: CreditPackItem): PricingPackRow {
  return {
    id: pack.lookup_key,
    title: `${pack.credits_granted} credits`,
    price: formatPrice(pack.amount_cents),
    detail: formatPerSession(pack.amount_cents, pack.credits_granted),
  }
}

function toPlanRow(plan: SubscriptionPlanItem): PricingPlanRow {
  return {
    id: plan.lookup_key,
    name: plan.display_name,
    price: formatPrice(plan.amount_cents),
    period: '/ month',
    detail: `${plan.credits_per_period} credits every month · ${formatPerSession(plan.amount_cents, plan.credits_per_period)}`,
  }
}

export function buildPricingRows(catalog: readonly CatalogItem[]): {
  packs: PricingPackRow[]
  plans: PricingPlanRow[]
} {
  return {
    packs: catalog.filter(isPack).map(toPackRow),
    plans: catalog.filter(isPlan).map(toPlanRow),
  }
}
