// Idempotent sync of the credit catalog (src/payment/catalog.ts) to Stripe.
// One Product per item (id = lookup_key, with its tax code) and one active
// Price per item carrying the lookup key (recurring monthly for subscription plans). A changed amount creates a new Price
// and transfers the lookup key to it; nothing is ever deleted or archived.
//
// Also creates or updates the one Mako-managed Customer Portal configuration
// (see sync-portal-configuration.mjs); FRONTEND_ORIGIN is required for it.
//
// Usage: STRIPE_SECRET_KEY=sk_test_... FRONTEND_ORIGIN=http://localhost:3000 node packages/shared-backend/scripts/sync-stripe-catalog.mjs [--live]
// Live keys (sk_live_/rk_live_) are refused unless --live is passed.
// Needs Node >= 22.18 (imports the catalog from TypeScript by type stripping).

import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { assertFrontendOrigin, syncPortalConfiguration } from './sync-portal-configuration.mjs'

export { assertFrontendOrigin }

export function assertSafeKey(secretKey, { allowLive }) {
  const key = secretKey?.trim()
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not set.')
  }
  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) {
    if (!allowLive) {
      throw new Error('Refusing to run with a live Stripe key. Pass --live to run against live mode.')
    }
    return 'live'
  }
  if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) {
    return 'test'
  }
  throw new Error('STRIPE_SECRET_KEY must start with sk_test_, rk_test_, sk_live_ or rk_live_.')
}

function isMissing(error) {
  return error?.code === 'resource_missing' || error?.statusCode === 404
}

async function assertTaxCodesExist(stripe, catalog) {
  const codes = [...new Set(catalog.map(function code(item) { return item.tax_code }))]
  for (const code of codes) {
    try {
      await stripe.taxCodes.retrieve(code)
    } catch (error) {
      if (isMissing(error)) {
        throw new Error(`Stripe tax code ${code} does not exist.`)
      }
      throw error
    }
  }
}

async function syncProduct(stripe, item) {
  let product
  try {
    product = await stripe.products.retrieve(item.lookup_key)
  } catch (error) {
    if (!isMissing(error)) {
      throw error
    }
  }

  if (!product) {
    await stripe.products.create(
      { id: item.lookup_key, name: item.display_name, tax_code: item.tax_code },
      { idempotencyKey: `catalog-product-${item.lookup_key}` },
    )
    return [`created product ${item.lookup_key} (tax code ${item.tax_code})`]
  }

  if (product.name !== item.display_name || product.tax_code !== item.tax_code) {
    await stripe.products.update(item.lookup_key, { name: item.display_name, tax_code: item.tax_code })
    return [`updated product ${item.lookup_key} (name, tax code ${item.tax_code})`]
  }
  return []
}

function isPlan(item) {
  return item.kind === 'subscription_plan'
}

function priceMatches(price, item) {
  if (price.unit_amount !== item.amount_cents || price.currency !== item.currency) {
    return false
  }
  return !isPlan(item) || price.recurring?.interval === item.interval
}

function priceCreditMetadata(item) {
  return isPlan(item)
    ? { credits_per_period: String(item.credits_per_period) }
    : { credits_granted: String(item.credits_granted) }
}

async function syncPrice(stripe, item) {
  const { data } = await stripe.prices.list({ lookup_keys: [item.lookup_key], active: true, limit: 1 })
  const existing = data[0]

  if (existing && priceMatches(existing, item)) {
    return []
  }

  const price = await stripe.prices.create(
    {
      product: item.lookup_key,
      currency: item.currency,
      unit_amount: item.amount_cents,
      lookup_key: item.lookup_key,
      transfer_lookup_key: Boolean(existing),
      ...(isPlan(item) ? { recurring: { interval: item.interval } } : {}),
      metadata: priceCreditMetadata(item),
    },
    { idempotencyKey: `catalog-price-${item.lookup_key}-${item.amount_cents}-${item.currency}${isPlan(item) ? `-${item.interval}` : ''}-after-${existing?.id ?? 'none'}` },
  )

  if (existing) {
    return [`transferred ${item.lookup_key} from ${existing.id} (${existing.unit_amount}) to ${price.id} (${item.amount_cents})`]
  }
  return [`created price ${price.id} for ${item.lookup_key} (${item.amount_cents} ${item.currency})`]
}

export async function syncCatalog({ stripe, catalog, frontendOrigin }) {
  const plans = catalog.filter(isPlan)
  const origin = plans.length > 0 ? assertFrontendOrigin(frontendOrigin) : undefined
  await assertTaxCodesExist(stripe, catalog)
  const changes = []
  for (const item of catalog) {
    changes.push(...await syncProduct(stripe, item))
    changes.push(...await syncPrice(stripe, item))
  }
  if (origin) {
    changes.push(...await syncPortalConfiguration({ stripe, plans, frontendOrigin: origin }))
  }
  return changes
}

async function main() {
  const mode = assertSafeKey(process.env.STRIPE_SECRET_KEY, { allowLive: process.argv.includes('--live') })
  const frontendOrigin = assertFrontendOrigin(process.env.FRONTEND_ORIGIN)
  console.log(`Stripe mode: ${mode}`)

  const { default: Stripe } = await import('stripe')
  const { CATALOG } = await import('../src/payment/catalog.ts')
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY.trim())

  const changes = await syncCatalog({ stripe, catalog: CATALOG, frontendOrigin })
  if (changes.length === 0) {
    console.log('No changes.')
    return
  }
  changes.forEach(function print(line) { console.log(line) })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(function fail(error) {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
