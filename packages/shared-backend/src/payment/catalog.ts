import type { SubscriptionPlan } from '@mako/shared'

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

/** Package ids stamped on PaymentIntents created before the catalog existed. */
const LEGACY_PACKAGE_ID_ALIASES: Readonly<Record<string, string>> = {
  credits_5: 'mako_credits_5',
  credits_10: 'mako_credits_10',
  credits_20: 'mako_credits_20',
}

export function listCatalogItems(): CatalogItem[]
export function listCatalogItems<Kind extends CatalogItemKind>(kind: Kind): Extract<CatalogItem, { kind: Kind }>[]
export function listCatalogItems(kind?: CatalogItemKind): CatalogItem[] {
  return CATALOG.filter(function matchKind(item) { return kind === undefined || item.kind === kind })
    .map(function clone(item) { return { ...item } })
}

export function listSubscriptionPlans(): SubscriptionPlan[] {
  return CATALOG.flatMap(function toPlan(item) {
    if (item.kind !== 'subscription_plan') {
      return []
    }
    return [{
      lookup_key: item.lookup_key,
      display_name: item.display_name,
      amount_cents: item.amount_cents,
      credits_per_period: item.credits_per_period,
      interval: item.interval,
    }]
  })
}

export function findCatalogItem(lookupKey: string): CatalogItem | undefined {
  return CATALOG.find(function matchKey(item) { return item.lookup_key === lookupKey })
}

/** Returns the catalog lookup key for a catalog key or a legacy `credits_N` id; undefined when neither. */
export function resolveLegacyPackageId(packageId: string): string | undefined {
  if (findCatalogItem(packageId)) {
    return packageId
  }
  return Object.hasOwn(LEGACY_PACKAGE_ID_ALIASES, packageId) ? LEGACY_PACKAGE_ID_ALIASES[packageId] : undefined
}
