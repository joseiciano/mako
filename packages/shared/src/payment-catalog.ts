type CatalogItemBase = {
  lookup_key: string
  display_name: string
  amount_cents: number
  currency: 'usd'
  tax_code: string
}

export type CreditPackItem = CatalogItemBase & {
  kind: 'credit_pack'
  credits_granted: number
}

export type SubscriptionPlanItem = CatalogItemBase & {
  kind: 'subscription_plan'
  credits_per_period: number
  interval: 'month'
}

export type CatalogItem = CreditPackItem | SubscriptionPlanItem
export type CatalogItemKind = CatalogItem['kind']

const GENERAL_ELECTRONIC_SERVICES_TAX_CODE = 'txcd_10000000'

export const CATALOG: readonly CatalogItem[] = [
  { lookup_key: 'mako_credits_5', kind: 'credit_pack', display_name: '5 Credits', amount_cents: 2500, currency: 'usd', credits_granted: 5, tax_code: GENERAL_ELECTRONIC_SERVICES_TAX_CODE },
  { lookup_key: 'mako_credits_10', kind: 'credit_pack', display_name: '10 Credits', amount_cents: 4500, currency: 'usd', credits_granted: 10, tax_code: GENERAL_ELECTRONIC_SERVICES_TAX_CODE },
  { lookup_key: 'mako_credits_20', kind: 'credit_pack', display_name: '20 Credits', amount_cents: 8000, currency: 'usd', credits_granted: 20, tax_code: GENERAL_ELECTRONIC_SERVICES_TAX_CODE },
  { lookup_key: 'mako_plan_practice_monthly', kind: 'subscription_plan', display_name: 'Practice', amount_cents: 1500, currency: 'usd', credits_per_period: 4, interval: 'month', tax_code: GENERAL_ELECTRONIC_SERVICES_TAX_CODE },
  { lookup_key: 'mako_plan_intensive_monthly', kind: 'subscription_plan', display_name: 'Intensive', amount_cents: 3600, currency: 'usd', credits_per_period: 12, interval: 'month', tax_code: GENERAL_ELECTRONIC_SERVICES_TAX_CODE },
]
