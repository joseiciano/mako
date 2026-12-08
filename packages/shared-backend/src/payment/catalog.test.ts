import { describe, expect, it } from 'vitest'
import { CATALOG, findCatalogItem, listCatalogItems, resolveLegacyPackageId } from './catalog'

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
    expect(CATALOG).toHaveLength(3)
  })

  it('finds items by lookup key and returns undefined for unknown keys', function testFind() {
    expect(findCatalogItem('mako_credits_10')?.credits_granted).toBe(10)
    expect(findCatalogItem('credits_10')).toBeUndefined()
  })

  it('maps legacy credits_N ids to catalog lookup keys', function testAlias() {
    expect(resolveLegacyPackageId('credits_20')).toBe('mako_credits_20')
    expect(resolveLegacyPackageId('mako_credits_20')).toBe('mako_credits_20')
    expect(resolveLegacyPackageId('nope')).toBeUndefined()
  })
})
