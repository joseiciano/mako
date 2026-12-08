import { describe, expect, it } from 'vitest'
import { CATALOG, findCatalogItem, listCatalogItems, listSubscriptionPlans, resolveLegacyPackageId } from './catalog'

describe('catalog', function catalogSuite() {
  it('lists the three credit packs keyed by Stripe lookup key with the tax code', function testPacks() {
    const packs = listCatalogItems('credit_pack')

    expect(packs.map(function key(item) { return item.lookup_key })).toEqual([
      'mako_credits_5',
      'mako_credits_10',
      'mako_credits_20',
    ])
    expect(packs.map(function cents(item) { return item.amount_cents })).toEqual([2500, 4500, 8000])
    expect(packs.every(function tax(item) { return item.tax_code === 'txcd_10000000' })).toBe(true)
    expect(CATALOG).toHaveLength(5)
  })

  it('lists the two monthly plans with the tax code and keeps them out of the packs', function testPlans() {
    const plans = listCatalogItems('subscription_plan')

    expect(plans.map(function key(item) { return item.lookup_key })).toEqual([
      'mako_plan_practice_monthly',
      'mako_plan_intensive_monthly',
    ])
    expect(plans.map(function cents(item) { return item.amount_cents })).toEqual([1500, 3600])
    expect(plans.every(function tax(item) { return item.tax_code === 'txcd_10000000' && item.currency === 'usd' })).toBe(true)
    expect(listCatalogItems('credit_pack').map(function key(item) { return item.lookup_key })).not.toContain('mako_plan_practice_monthly')
  })

  it('maps plans to the public plan shape', function testPlanShape() {
    expect(listSubscriptionPlans()).toEqual([
      { lookup_key: 'mako_plan_practice_monthly', display_name: 'Practice', amount_cents: 1500, credits_per_period: 4, interval: 'month' },
      { lookup_key: 'mako_plan_intensive_monthly', display_name: 'Intensive', amount_cents: 3600, credits_per_period: 12, interval: 'month' },
    ])
  })

  it('finds items by lookup key and returns undefined for unknown keys', function testFind() {
    expect(findCatalogItem('mako_credits_10')).toMatchObject({ kind: 'credit_pack', credits_granted: 10 })
    expect(findCatalogItem('credits_10')).toBeUndefined()
  })

  it('maps legacy credits_N ids to catalog lookup keys', function testAlias() {
    expect(resolveLegacyPackageId('credits_20')).toBe('mako_credits_20')
    expect(resolveLegacyPackageId('mako_credits_20')).toBe('mako_credits_20')
    expect(resolveLegacyPackageId('nope')).toBeUndefined()
  })
})
