import type { Stripe } from 'stripe'
import { CatalogPriceMissingError, type PaymentServiceLogger } from './types'

export type PriceResolver = {
  resolvePrice(lookupKey: string): Promise<Stripe.Price>
}

type PriceResolverOptions = {
  stripe: Stripe
  logger: PaymentServiceLogger
  cache?: Map<string, Stripe.Price>
}

// Module scope lives as long as the Worker isolate; a redeploy or restart clears it.
const isolatePriceCache = new Map<string, Stripe.Price>()

export function createPriceResolver(options: PriceResolverOptions): PriceResolver {
  const cache = options.cache ?? isolatePriceCache

  return {
    async resolvePrice(lookupKey) {
      const cached = cache.get(lookupKey)
      if (cached) {
        return cached
      }

      const result = await options.stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
      const price = result.data[0]
      if (!price) {
        options.logger.error('catalog.price_missing', { lookupKey })
        throw new CatalogPriceMissingError(lookupKey)
      }

      cache.set(lookupKey, price)
      return price
    },
  }
}
