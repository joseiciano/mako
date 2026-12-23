import { describe, expect, it } from 'vitest'
import { CATALOG } from './payment-catalog'

describe('payment catalog', function describeCatalog() {
  it('pins the credit packs and subscription plans', function pinsCatalog() {
    expect(
      CATALOG.map(function summarize(item) {
        return item.kind === 'credit_pack'
          ? [item.lookup_key, item.kind, item.amount_cents, item.credits_granted]
          : [item.lookup_key, item.kind, item.amount_cents, item.credits_per_period]
      }),
    ).toEqual([
      ['mako_credits_5', 'credit_pack', 2500, 5],
      ['mako_credits_10', 'credit_pack', 4500, 10],
      ['mako_credits_20', 'credit_pack', 8000, 20],
      ['mako_plan_practice_monthly', 'subscription_plan', 1500, 4],
      ['mako_plan_intensive_monthly', 'subscription_plan', 3600, 12],
    ])
  })
})
