import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import { createPriceResolver } from './price-resolver'
import { CatalogPriceMissingError } from './types'

function setup(listResult: Array<{ id: string }>) {
  const list = vi.fn().mockResolvedValue({ data: listResult })
  const stripe = { prices: { list } } as unknown as Stripe
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const resolver = createPriceResolver({ stripe, logger, cache: new Map() })
  return { list, logger, resolver }
}

describe('createPriceResolver', function priceResolverSuite() {
  it('looks the active price up by lookup key', async function testHit() {
    const { list, resolver } = setup([{ id: 'price_1' }])

    const price = await resolver.resolvePrice('mako_credits_5')

    expect(price.id).toBe('price_1')
    expect(list).toHaveBeenCalledWith({ lookup_keys: ['mako_credits_5'], active: true, limit: 1 })
  })

  it('reuses the cached price for later calls', async function testCache() {
    const { list, resolver } = setup([{ id: 'price_1' }])

    await resolver.resolvePrice('mako_credits_5')
    await resolver.resolvePrice('mako_credits_5')

    expect(list).toHaveBeenCalledTimes(1)
  })

  it('logs catalog.price_missing with the lookup key and throws when Stripe has no price', async function testMissing() {
    const { logger, resolver } = setup([])

    await expect(resolver.resolvePrice('mako_credits_5')).rejects.toBeInstanceOf(CatalogPriceMissingError)
    expect(logger.error).toHaveBeenCalledWith('catalog.price_missing', { lookupKey: 'mako_credits_5' })
  })

  it('does not cache a missing price', async function testMissingNotCached() {
    const { list, resolver } = setup([])

    await expect(resolver.resolvePrice('mako_credits_5')).rejects.toThrow()
    await expect(resolver.resolvePrice('mako_credits_5')).rejects.toThrow()

    expect(list).toHaveBeenCalledTimes(2)
  })
})
