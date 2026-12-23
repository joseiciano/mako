import { CATALOG } from '@mako/shared/payment-catalog'
import type { CatalogItem, CatalogItemKind } from '@mako/shared/payment-catalog'
import type { SubscriptionPlan } from '@mako/shared'

export { CATALOG }
export type { CatalogItem, CatalogItemKind, CreditPackItem, SubscriptionPlanItem } from '@mako/shared/payment-catalog'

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
