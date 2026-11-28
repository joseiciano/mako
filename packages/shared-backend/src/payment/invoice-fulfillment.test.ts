import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import type { CreditService } from '../credit/credit-service'
import { CreditAccountNotFoundError, CreditIdempotencyConflictError } from '../credit/types'
import { InvoiceFulfillment } from './invoice-fulfillment'

type Overrides = Partial<Record<string, unknown>>

function subscriptionLine(priceId = 'price_practice', overrides: Overrides = {}) {
  return {
    id: 'il_1',
    parent: { type: 'subscription_item_details', subscription_item_details: { subscription: 'sub_1' } },
    pricing: { price_details: { price: priceId, product: 'prod_1' } },
    ...overrides,
  }
}

function buildInvoice(overrides: Overrides = {}): Stripe.Invoice {
  return {
    id: 'in_1',
    object: 'invoice',
    billing_reason: 'subscription_create',
    amount_paid: 1500,
    currency: 'usd',
    customer: 'cus_1',
    attempt_count: 1,
    parent: { type: 'subscription_details', quote_details: null, subscription_details: { subscription: 'sub_1', metadata: null } },
    lines: { object: 'list', data: [subscriptionLine()], has_more: false },
    ...overrides,
  } as unknown as Stripe.Invoice
}

function setup(options: {
  invoice?: Stripe.Invoice
  trust?: boolean
  prices?: Record<string, string | null>
  metadataUserId?: string | null
  ownerUserId?: string | null
} = {}) {
  const invoicesRetrieve = vi.fn().mockResolvedValue(options.invoice ?? buildInvoice())
  const prices = options.prices ?? { price_practice: 'mako_plan_practice_monthly', price_intensive: 'mako_plan_intensive_monthly' }
  const pricesRetrieve = vi.fn(async function retrievePrice(id: string) {
    return { id, lookup_key: prices[id] ?? null }
  })
  const subscriptionsRetrieve = vi.fn().mockResolvedValue({
    id: 'sub_1',
    customer: 'cus_1',
    metadata: options.metadataUserId === null ? {} : { user_id: options.metadataUserId ?? 'user-1' },
  })
  const grantCredits = vi.fn().mockResolvedValue({})
  const findUserIdByStripeCustomerId = vi.fn().mockResolvedValue(options.ownerUserId === undefined ? 'user-1' : options.ownerUserId)
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const stripe = {
    invoices: { retrieve: invoicesRetrieve },
    prices: { retrieve: pricesRetrieve },
    subscriptions: { retrieve: subscriptionsRetrieve },
  } as unknown as Stripe
  const fulfillment = new InvoiceFulfillment(
    stripe,
    { grantCredits } as unknown as CreditService,
    { findUserIdByStripeCustomerId },
    logger,
    options.trust ?? false,
    new Map(),
  )
  return { fulfillment, invoicesRetrieve, pricesRetrieve, subscriptionsRetrieve, grantCredits, logger }
}

describe('InvoiceFulfillment.fulfill', function fulfillSuite() {
  it('retrieves the invoice and grants the plan credits keyed by invoice id', async function testGrant() {
    const { fulfillment, invoicesRetrieve, pricesRetrieve, grantCredits } = setup()

    const outcome = await fulfillment.fulfill(buildInvoice({ amount_paid: 1, lines: undefined }))

    expect(outcome).toBe('granted')
    expect(invoicesRetrieve).toHaveBeenCalledWith('in_1')
    expect(pricesRetrieve).toHaveBeenCalledWith('price_practice')
    expect(grantCredits).toHaveBeenCalledTimes(1)
    expect(grantCredits).toHaveBeenCalledWith({
      userId: 'user-1',
      amount: 1500,
      creditsGranted: 4,
      stripeSourceId: 'in_1',
      sourceType: 'invoice',
    })
  })

  it('grants a renewal on subscription_cycle at the intensive plan', async function testCycle() {
    const invoice = buildInvoice({
      billing_reason: 'subscription_cycle',
      amount_paid: 3600,
      lines: { object: 'list', data: [subscriptionLine('price_intensive')], has_more: false },
    })
    const { fulfillment, grantCredits } = setup({ invoice })

    expect(await fulfillment.fulfill(invoice)).toBe('granted')
    expect(grantCredits).toHaveBeenCalledWith(expect.objectContaining({ amount: 3600, creditsGranted: 12, stripeSourceId: 'in_1' }))
  })

  it('treats a replay as an idempotent duplicate and logs at info', async function testReplay() {
    const { fulfillment, grantCredits, logger } = setup()
    grantCredits.mockRejectedValueOnce(new CreditIdempotencyConflictError('in_1'))

    expect(await fulfillment.fulfill(buildInvoice())).toBe('duplicate')
    expect(logger.info).toHaveBeenCalledWith('invoice.idempotent_duplicate', expect.objectContaining({ invoiceId: 'in_1' }))
    expect(logger.error).not.toHaveBeenCalled()
  })

  it.each(['subscription_update', 'manual', 'subscription_threshold', 'upcoming'])(
    'grants nothing and logs at info for unpaid billing reason %s',
    async function testReason(reason) {
      const invoice = buildInvoice({ billing_reason: reason, amount_paid: 0 })
      const { fulfillment, grantCredits, logger, subscriptionsRetrieve } = setup({ invoice })

      expect(await fulfillment.fulfill(invoice)).toBe('ignored')
      expect(grantCredits).not.toHaveBeenCalled()
      expect(subscriptionsRetrieve).not.toHaveBeenCalled()
      expect(logger.info).toHaveBeenCalledWith('invoice.ignored_billing_reason', expect.objectContaining({ invoiceId: 'in_1', billingReason: reason }))
      expect(logger.warn).not.toHaveBeenCalled()
    },
  )

  it('logs a paid subscription invoice with an ignored billing reason at warn with identifiers', async function testPaidIgnored() {
    const invoice = buildInvoice({ billing_reason: 'subscription_update', amount_paid: 1500 })
    const { fulfillment, grantCredits, logger } = setup({ invoice })

    expect(await fulfillment.fulfill(invoice)).toBe('ignored')
    expect(grantCredits).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('invoice.ignored_billing_reason', {
      invoiceId: 'in_1',
      subscriptionId: 'sub_1',
      billingReason: 'subscription_update',
      amountPaid: 1500,
    })
    expect(logger.info).not.toHaveBeenCalled()
  })

  it('keeps a paid ignored invoice without a subscription parent at info', async function testPaidNoSub() {
    const invoice = buildInvoice({ billing_reason: 'manual', amount_paid: 1500, parent: null })
    const { fulfillment, logger } = setup({ invoice })

    expect(await fulfillment.fulfill(invoice)).toBe('ignored')
    expect(logger.warn).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith('invoice.ignored_billing_reason', expect.objectContaining({ invoiceId: 'in_1' }))
  })

  it('uses the event invoice without retrieving it when the trust seam is on and lines are present', async function testTrust() {
    const { fulfillment, invoicesRetrieve, grantCredits } = setup({ trust: true })

    expect(await fulfillment.fulfill(buildInvoice())).toBe('granted')
    expect(invoicesRetrieve).not.toHaveBeenCalled()
    expect(grantCredits).toHaveBeenCalledTimes(1)
  })

  it('trusts the embedded expanded price and subscription metadata when the seam is on', async function testTrustEmbedded() {
    const invoice = buildInvoice({
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1', metadata: { user_id: 'user-1' } } },
      lines: {
        object: 'list',
        data: [subscriptionLine({ id: 'price_practice', lookup_key: 'mako_plan_practice_monthly' } as never)],
        has_more: false,
      },
    })
    const { fulfillment, pricesRetrieve, subscriptionsRetrieve, grantCredits } = setup({ trust: true })

    expect(await fulfillment.fulfill(invoice)).toBe('granted')
    expect(pricesRetrieve).not.toHaveBeenCalled()
    expect(subscriptionsRetrieve).not.toHaveBeenCalled()
    expect(grantCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', stripeSourceId: 'in_1' }))
  })

  it('ignores an embedded price object and retrieves when the seam is off', async function testProductionRetrievesPrice() {
    const invoice = buildInvoice({
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1', metadata: { user_id: 'user-9' } } },
      lines: {
        object: 'list',
        data: [subscriptionLine({ id: 'price_practice', lookup_key: 'mako_plan_intensive_monthly' } as never)],
        has_more: false,
      },
    })
    const { fulfillment, invoicesRetrieve, pricesRetrieve, subscriptionsRetrieve, grantCredits } = setup({ invoice })

    expect(await fulfillment.fulfill(invoice)).toBe('granted')
    expect(invoicesRetrieve).toHaveBeenCalledWith('in_1')
    expect(pricesRetrieve).toHaveBeenCalledWith('price_practice')
    expect(subscriptionsRetrieve).toHaveBeenCalledWith('sub_1')
    expect(grantCredits).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', creditsGranted: 4 }))
  })

  it('reads the price lookup key once per price id across invoices', async function testCache() {
    const { fulfillment, pricesRetrieve } = setup()

    await fulfillment.fulfill(buildInvoice())
    await fulfillment.fulfill(buildInvoice({ id: 'in_2' }))

    expect(pricesRetrieve).toHaveBeenCalledTimes(1)
  })

  describe('unfulfillable invoices', function unfulfillableSuite() {
    async function expectUnfulfillable(
      invoice: Stripe.Invoice,
      reason: string,
      options: Parameters<typeof setup>[0] = {},
    ) {
      const { fulfillment, grantCredits, logger } = setup({ ...options, invoice })
      expect(await fulfillment.fulfill(invoice)).toBe('unfulfillable')
      expect(grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'invoice.unfulfillable',
        expect.objectContaining({ reason, invoiceId: 'in_1', subscriptionId: 'sub_1', customerId: 'cus_1' }),
      )
      return logger.error.mock.calls[0][1] as Record<string, unknown>
    }

    it('logs every identifier and amount', async function testIdentifiers() {
      const context = await expectUnfulfillable(buildInvoice({ amount_paid: 999 }), 'amount_mismatch')
      expect(context).toMatchObject({
        lookupKey: 'mako_plan_practice_monthly',
        amountPaid: 999,
        expectedAmount: 1500,
        currency: 'usd',
      })
    })

    it('rejects a wrong currency', async function testCurrency() {
      await expectUnfulfillable(buildInvoice({ currency: 'eur' }), 'currency_mismatch')
    })

    it('rejects an unknown lookup key', async function testUnknown() {
      await expectUnfulfillable(buildInvoice(), 'unknown_lookup_key', { prices: { price_practice: 'mystery' } })
    })

    it('rejects a credit pack key', async function testPack() {
      await expectUnfulfillable(buildInvoice(), 'unknown_lookup_key', { prices: { price_practice: 'mako_credits_5' } })
    })

    it('rejects a price without a lookup key', async function testNoKey() {
      await expectUnfulfillable(buildInvoice(), 'unknown_lookup_key', { prices: { price_practice: null } })
    })

    it('rejects a subscription line without a price', async function testNoPrice() {
      const line = subscriptionLine('x', { pricing: { price_details: undefined } })
      await expectUnfulfillable(
        buildInvoice({ lines: { object: 'list', data: [line], has_more: false } }),
        'missing_price',
      )
    })

    it('rejects several subscription lines', async function testSeveral() {
      const lines = { object: 'list', data: [subscriptionLine(), subscriptionLine('price_intensive')], has_more: false }
      await expectUnfulfillable(buildInvoice({ lines }), 'line_count')
    })

    it('rejects an invoice whose lines have a further page', async function testPaginated() {
      const lines = { object: 'list', data: [subscriptionLine()], has_more: true }
      await expectUnfulfillable(buildInvoice({ lines }), 'lines_paginated')
    })

    it('rejects an invoice with no subscription line', async function testNone() {
      const other = { id: 'il_2', parent: { type: 'invoice_item_details' }, pricing: null }
      await expectUnfulfillable(buildInvoice({ lines: { object: 'list', data: [other], has_more: false } }), 'line_count')
    })

    it('rejects an invoice without a subscription parent', async function testNoSub() {
      const invoice = buildInvoice({ parent: null })
      const { fulfillment, grantCredits, logger } = setup({ invoice })
      expect(await fulfillment.fulfill(invoice)).toBe('unfulfillable')
      expect(grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith('invoice.unfulfillable', expect.objectContaining({ reason: 'missing_subscription', invoiceId: 'in_1' }))
    })

    it('rejects a user mismatch between metadata and the customer owner', async function testMismatch() {
      await expectUnfulfillable(buildInvoice(), 'user_mismatch', { metadataUserId: 'user-2' })
    })

    it('rejects a subscription without user metadata', async function testMissingMetadata() {
      await expectUnfulfillable(buildInvoice(), 'missing_metadata', { metadataUserId: null })
    })

    it('rejects an unknown customer', async function testCustomerUnknown() {
      await expectUnfulfillable(buildInvoice(), 'customer_unknown', { ownerUserId: null })
    })

    it('rejects a user without a credit account', async function testNoAccount() {
      const invoice = buildInvoice()
      const { fulfillment, grantCredits, logger } = setup({ invoice })
      grantCredits.mockRejectedValueOnce(new CreditAccountNotFoundError('user-1'))

      expect(await fulfillment.fulfill(invoice)).toBe('unfulfillable')
      expect(logger.error).toHaveBeenCalledWith('invoice.unfulfillable', expect.objectContaining({ reason: 'user_not_found', userId: 'user-1' }))
    })
  })

  describe('transient errors', function transientSuite() {
    it('propagates a Stripe invoice retrieve failure', async function testInvoiceRetrieve() {
      const { fulfillment, invoicesRetrieve, grantCredits } = setup()
      invoicesRetrieve.mockRejectedValueOnce(new Error('stripe down'))

      await expect(fulfillment.fulfill(buildInvoice())).rejects.toThrow('stripe down')
      expect(grantCredits).not.toHaveBeenCalled()
    })

    it('propagates a Stripe price retrieve failure', async function testPriceRetrieve() {
      const { fulfillment, pricesRetrieve } = setup()
      pricesRetrieve.mockRejectedValueOnce(new Error('price down'))

      await expect(fulfillment.fulfill(buildInvoice())).rejects.toThrow('price down')
    })

    it('propagates a subscription retrieve failure', async function testSubscriptionRetrieve() {
      const { fulfillment, subscriptionsRetrieve } = setup()
      subscriptionsRetrieve.mockRejectedValueOnce(new Error('sub down'))

      await expect(fulfillment.fulfill(buildInvoice())).rejects.toThrow('sub down')
    })

    it('propagates a database failure from the grant', async function testDb() {
      const { fulfillment, grantCredits, logger } = setup()
      grantCredits.mockRejectedValueOnce(new Error('db down'))

      await expect(fulfillment.fulfill(buildInvoice())).rejects.toThrow('db down')
      expect(logger.error).not.toHaveBeenCalled()
    })
  })
})

describe('InvoiceFulfillment.recordPaymentFailure', function failureSuite() {
  it('logs invoice.payment_failed at warn with identifiers and grants nothing', async function testWarn() {
    const { fulfillment, grantCredits, logger } = setup()

    await fulfillment.recordPaymentFailure(buildInvoice({ attempt_count: 2, billing_reason: 'subscription_cycle' }))

    expect(grantCredits).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('invoice.payment_failed', {
      invoiceId: 'in_1',
      subscriptionId: 'sub_1',
      customerId: 'cus_1',
      userId: 'user-1',
      attemptCount: 2,
      billingReason: 'subscription_cycle',
    })
  })

  it('logs with a null user when it cannot be resolved', async function testNullUser() {
    const { fulfillment, logger } = setup({ ownerUserId: null })

    await fulfillment.recordPaymentFailure(buildInvoice())

    expect(logger.warn).toHaveBeenCalledWith('invoice.payment_failed', expect.objectContaining({ userId: null }))
  })

  it('never throws on missing data or lookup failures', async function testNoThrow() {
    const { fulfillment, subscriptionsRetrieve, logger } = setup()
    subscriptionsRetrieve.mockRejectedValueOnce(new Error('stripe down'))

    await expect(fulfillment.recordPaymentFailure(buildInvoice())).resolves.toBeUndefined()
    await expect(
      fulfillment.recordPaymentFailure(buildInvoice({ parent: null, customer: null, attempt_count: undefined })),
    ).resolves.toBeUndefined()
    expect(logger.warn).toHaveBeenCalledTimes(2)
    expect(logger.warn).toHaveBeenLastCalledWith(
      'invoice.payment_failed',
      expect.objectContaining({ subscriptionId: null, customerId: null, userId: null, attemptCount: null }),
    )
  })
})
