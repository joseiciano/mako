import { describe, expect, it } from 'vitest'
import { assertFrontendOrigin, assertSafeKey, syncCatalog } from './sync-stripe-catalog.mjs'

type FakeProduct = { id: string; name: string; tax_code: string }
type FakeConfiguration = { id: string; active: boolean; metadata: Record<string, string>; [key: string]: unknown }
type FakePrice = { id: string; product: string; unit_amount: number; currency: string; lookup_key: string | null; active: boolean; recurring?: { interval: string }; metadata?: Record<string, string> }

const catalog = [
  { lookup_key: 'mako_credits_5', kind: 'credit_pack', display_name: '5 Credits', amount_cents: 2500, currency: 'usd', credits_granted: 5, tax_code: 'txcd_10000000' },
  { lookup_key: 'mako_credits_10', kind: 'credit_pack', display_name: '10 Credits', amount_cents: 4500, currency: 'usd', credits_granted: 10, tax_code: 'txcd_10000000' },
]

const plan = { lookup_key: 'mako_plan_practice_monthly', kind: 'subscription_plan', display_name: 'Practice', amount_cents: 1500, currency: 'usd', credits_per_period: 4, interval: 'month', tax_code: 'txcd_10000000' }

function createFakeStripe(knownTaxCodes = ['txcd_10000000']) {
  const products = new Map<string, FakeProduct>()
  const prices: FakePrice[] = []
  const configurations: FakeConfiguration[] = []
  const calls = { deletes: 0, idempotencyKeys: [] as string[], configCreates: 0, configUpdates: 0 }
  let configSeq = 0
  let priceSeq = 0
  const stripe = {
    taxCodes: {
      async retrieve(id: string) {
        if (!knownTaxCodes.includes(id)) {
          throw Object.assign(new Error('No such tax code'), { code: 'resource_missing' })
        }
        return { id }
      },
    },
    products: {
      async retrieve(id: string) {
        const product = products.get(id)
        if (!product) {
          throw Object.assign(new Error('No such product'), { code: 'resource_missing' })
        }
        return product
      },
      async create(params: FakeProduct, options: { idempotencyKey: string }) {
        calls.idempotencyKeys.push(options.idempotencyKey)
        products.set(params.id, { ...params })
        return params
      },
      async update(id: string, params: Partial<FakeProduct>) {
        const next = { ...products.get(id)!, ...params }
        products.set(id, next)
        return next
      },
    },
    billingPortal: {
      configurations: {
        async list(params: { active?: boolean; limit?: number; starting_after?: string }) {
          const data = configurations.filter(function match(c) { return params.active === undefined || c.active === params.active })
          return { data, has_more: false }
        },
        async create(params: Record<string, unknown>, options: { idempotencyKey: string }) {
          calls.idempotencyKeys.push(options.idempotencyKey)
          calls.configCreates += 1
          const config = { metadata: {}, ...params, id: `bpc_${++configSeq}`, active: true } as FakeConfiguration
          configurations.push(config)
          return config
        },
        async update(id: string, params: Record<string, unknown>) {
          calls.configUpdates += 1
          const config = configurations.find(function byId(c) { return c.id === id })!
          Object.assign(config, params)
          return config
        },
      },
    },
    prices: {
      async list(params: { lookup_keys: string[]; active: boolean }) {
        return { data: prices.filter(function match(p) { return p.active && p.lookup_key !== null && params.lookup_keys.includes(p.lookup_key) }) }
      },
      async create(params: { product: string; unit_amount: number; currency: string; lookup_key: string; transfer_lookup_key?: boolean; recurring?: { interval: string }; metadata?: Record<string, string> }, options: { idempotencyKey: string }) {
        calls.idempotencyKeys.push(options.idempotencyKey)
        if (params.transfer_lookup_key) {
          for (const price of prices) {
            if (price.lookup_key === params.lookup_key) price.lookup_key = null
          }
        }
        const price = { id: `price_${++priceSeq}`, product: params.product, unit_amount: params.unit_amount, currency: params.currency, lookup_key: params.lookup_key, active: true, recurring: params.recurring, metadata: params.metadata }
        prices.push(price)
        return price
      },
    },
  }
  return { stripe, products, prices, configurations, calls }
}

describe('syncCatalog', function syncCatalogSuite() {
  it('creates products with tax codes and prices with lookup keys when missing', async function testCreate() {
    const fake = createFakeStripe()

    const changes = await syncCatalog({ stripe: fake.stripe, catalog })

    expect(changes).toHaveLength(4)
    expect(fake.products.get('mako_credits_5')?.tax_code).toBe('txcd_10000000')
    expect(fake.prices.map(function key(p) { return [p.lookup_key, p.unit_amount] })).toEqual([['mako_credits_5', 2500], ['mako_credits_10', 4500]])
    expect(fake.calls.idempotencyKeys.every(Boolean)).toBe(true)
  })

  it('reports no changes on a second run', async function testNoop() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog })

    const changes = await syncCatalog({ stripe: fake.stripe, catalog })

    expect(changes).toEqual([])
    expect(fake.prices).toHaveLength(2)
  })

  it('creates a new price and transfers the lookup key when the amount changed, keeping the old price', async function testTransfer() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog })
    const raised = catalog.map(function raise(item) { return item.lookup_key === 'mako_credits_5' ? { ...item, amount_cents: 3000 } : item })

    const changes = await syncCatalog({ stripe: fake.stripe, catalog: raised })

    expect(changes).toHaveLength(1)
    const active = fake.prices.find(function byKey(p) { return p.lookup_key === 'mako_credits_5' })
    expect(active?.unit_amount).toBe(3000)
    const old = fake.prices.find(function oldPrice(p) { return p.unit_amount === 2500 })
    expect(old).toMatchObject({ lookup_key: null, active: true })
    expect(fake.prices).toHaveLength(3)
  })

  it('creates a recurring monthly price with period credits for a plan, once', async function testRecurring() {
    const fake = createFakeStripe()

    const first = await syncCatalog({ stripe: fake.stripe, catalog: [plan], frontendOrigin: 'http://localhost:3000' })
    const second = await syncCatalog({ stripe: fake.stripe, catalog: [plan], frontendOrigin: 'http://localhost:3000' })

    expect(first).toHaveLength(3)
    expect(second).toEqual([])
    expect(fake.prices).toHaveLength(1)
    expect(fake.prices[0]).toMatchObject({ unit_amount: 1500, lookup_key: 'mako_plan_practice_monthly', recurring: { interval: 'month' }, metadata: { credits_per_period: '4' } })
  })

  it('transfers the lookup key to a new recurring price when a plan amount changes', async function testRecurringTransfer() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog: [plan], frontendOrigin: 'http://localhost:3000' })

    const changes = await syncCatalog({ stripe: fake.stripe, catalog: [{ ...plan, amount_cents: 1800 }], frontendOrigin: 'http://localhost:3000' })

    expect(changes).toHaveLength(2)
    expect(fake.prices).toHaveLength(2)
    expect(fake.prices.find(function byKey(p) { return p.lookup_key === 'mako_plan_practice_monthly' })).toMatchObject({ unit_amount: 1800, recurring: { interval: 'month' } })
    expect(fake.prices.find(function old(p) { return p.unit_amount === 1500 })).toMatchObject({ lookup_key: null, active: true })
  })

  it('never deletes anything', async function testNeverDeletes() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog })

    await syncCatalog({ stripe: fake.stripe, catalog: catalog.slice(0, 1) })

    expect(fake.products.size).toBe(2)
    expect(fake.prices).toHaveLength(2)
  })

  it('fails before changing anything when the tax code does not exist', async function testTaxCode() {
    const fake = createFakeStripe([])

    await expect(syncCatalog({ stripe: fake.stripe, catalog })).rejects.toThrow(/txcd_10000000/)
    expect(fake.products.size).toBe(0)
  })
})

describe('portal configuration sync', function portalSuite() {
  const frontendOrigin = 'http://localhost:3000'
  const plans = [plan, { ...plan, lookup_key: 'mako_plan_intensive_monthly', display_name: 'Intensive', amount_cents: 3600, credits_per_period: 12 }]

  it('creates one Mako-managed configuration with the spec settings', async function testCreate() {
    const fake = createFakeStripe()

    await syncCatalog({ stripe: fake.stripe, catalog: [...catalog, ...plans], frontendOrigin })

    expect(fake.configurations).toHaveLength(1)
    const [config] = fake.configurations
    const priceId = function priceId(key: string) { return fake.prices.find(function byKey(p) { return p.lookup_key === key })?.id }
    expect(config.metadata).toEqual({ mako_managed: 'true' })
    expect(config.default_return_url).toBe('http://localhost:3000/billing')
    expect(config.business_profile).toEqual({ headline: expect.any(String) })
    expect(config.features).toMatchObject({
      customer_update: { enabled: true, allowed_updates: ['email'] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: 'at_period_end', cancellation_reason: { enabled: true } },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ['price'],
        proration_behavior: 'none',
        schedule_at_period_end: { conditions: [{ type: 'decreasing_item_amount' }] },
        products: [
          { product: 'mako_plan_practice_monthly', prices: [priceId('mako_plan_practice_monthly')] },
          { product: 'mako_plan_intensive_monthly', prices: [priceId('mako_plan_intensive_monthly')] },
        ],
      },
    })
    expect(fake.calls.idempotencyKeys.every(Boolean)).toBe(true)
  })

  it('creates and updates nothing on a second run', async function testNoop() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })

    const changes = await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })

    expect(changes).toEqual([])
    expect(fake.calls.configCreates).toBe(1)
    expect(fake.calls.configUpdates).toBe(0)
  })

  it('updates the same configuration in place when a plan price changes', async function testUpdate() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })
    const raised = plans.map(function raise(item) { return item.lookup_key === 'mako_plan_practice_monthly' ? { ...item, amount_cents: 1800 } : item })

    await syncCatalog({ stripe: fake.stripe, catalog: raised, frontendOrigin })

    expect(fake.configurations).toHaveLength(1)
    expect(fake.calls.configUpdates).toBe(1)
    const newPrice = fake.prices.find(function byKey(p) { return p.lookup_key === 'mako_plan_practice_monthly' })
    expect(JSON.stringify(fake.configurations[0].features)).toContain(newPrice!.id)
  })

  it('repairs drifted settings on an existing managed configuration', async function testDrift() {
    const fake = createFakeStripe()
    await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })
    Object.assign(fake.configurations[0], { default_return_url: 'https://elsewhere.example/billing' })

    await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })

    expect(fake.calls.configUpdates).toBe(1)
    expect(fake.configurations[0].default_return_url).toBe('http://localhost:3000/billing')
  })

  it('leaves configurations that are not Mako-managed alone and creates its own', async function testForeign() {
    const fake = createFakeStripe()
    fake.configurations.push({ id: 'bpc_foreign', active: true, metadata: {} })

    await syncCatalog({ stripe: fake.stripe, catalog: plans, frontendOrigin })

    expect(fake.configurations).toHaveLength(2)
    expect(fake.calls.configUpdates).toBe(0)
  })

  it('skips the portal step for a packs-only catalog', async function testPacksOnly() {
    const fake = createFakeStripe()

    await syncCatalog({ stripe: fake.stripe, catalog })

    expect(fake.calls.configCreates).toBe(0)
  })

  it('fails before changing anything when plans need a portal but FRONTEND_ORIGIN is missing', async function testMissingOrigin() {
    const fake = createFakeStripe()

    await expect(syncCatalog({ stripe: fake.stripe, catalog: plans })).rejects.toThrow(/FRONTEND_ORIGIN/)
    expect(fake.products.size).toBe(0)
  })
})

describe('assertFrontendOrigin', function originSuite() {
  it('returns the origin without a trailing slash', function testValid() {
    expect(assertFrontendOrigin('http://localhost:3000/')).toBe('http://localhost:3000')
    expect(assertFrontendOrigin(' https://app.example.com ')).toBe('https://app.example.com')
  })

  it('fails clearly when missing or not an http(s) origin', function testInvalid() {
    expect(() => assertFrontendOrigin(undefined)).toThrow(/FRONTEND_ORIGIN is not set/)
    expect(() => assertFrontendOrigin('  ')).toThrow(/FRONTEND_ORIGIN is not set/)
    expect(() => assertFrontendOrigin('not a url')).toThrow(/FRONTEND_ORIGIN/)
    expect(() => assertFrontendOrigin('ftp://example.com')).toThrow(/FRONTEND_ORIGIN/)
  })
})

describe('assertSafeKey', function assertSafeKeySuite() {
  it('accepts test keys and reports test mode', function testTestKey() {
    expect(assertSafeKey('sk_test_abc', { allowLive: false })).toBe('test')
    expect(assertSafeKey('rk_test_abc', { allowLive: false })).toBe('test')
  })

  it('refuses a missing key', function testMissing() {
    expect(() => assertSafeKey(undefined, { allowLive: false })).toThrow(/STRIPE_SECRET_KEY/)
    expect(() => assertSafeKey('  ', { allowLive: false })).toThrow(/STRIPE_SECRET_KEY/)
  })

  it('refuses live keys unless --live is passed', function testLive() {
    expect(() => assertSafeKey('sk_live_abc', { allowLive: false })).toThrow(/--live/)
    expect(() => assertSafeKey('rk_live_abc', { allowLive: false })).toThrow(/--live/)
    expect(assertSafeKey('sk_live_abc', { allowLive: true })).toBe('live')
  })

  it('does not echo the key in its error', function testNoLeak() {
    expect(() => assertSafeKey('sk_live_supersecret', { allowLive: false })).toThrow(expect.not.stringContaining('supersecret'))
  })
})
