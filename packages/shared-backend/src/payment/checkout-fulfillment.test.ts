import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import type { CreditService } from '../credit/credit-service'
import { CreditAccountNotFoundError, CreditIdempotencyConflictError } from '../credit/types'
import { CheckoutFulfillment } from './checkout-fulfillment'

type SessionOverrides = Partial<Record<string, unknown>>

function buildSession(overrides: SessionOverrides = {}): Stripe.Checkout.Session {
  return {
    id: 'cs_test_1',
    object: 'checkout.session',
    mode: 'payment',
    payment_status: 'paid',
    client_reference_id: 'user-1',
    customer: 'cus_1',
    payment_intent: 'pi_1',
    amount_total: 4500,
    currency: 'usd',
    metadata: { user_id: 'user-1', lookup_key: 'mako_credits_10', kind: 'credit_pack' },
    line_items: {
      object: 'list',
      data: [{ price: { lookup_key: 'mako_credits_10' }, quantity: 1 }],
    },
    ...overrides,
  } as unknown as Stripe.Checkout.Session
}

function setup(options: { trustEventLineItems?: boolean; retrieved?: Stripe.Checkout.Session } = {}) {
  const retrieve = vi.fn().mockResolvedValue(options.retrieved ?? buildSession())
  const grantCredits = vi.fn().mockResolvedValue({})
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const stripe = { checkout: { sessions: { retrieve } } } as unknown as Stripe
  const creditService = { grantCredits } as unknown as CreditService
  const fulfillment = new CheckoutFulfillment(stripe, creditService, logger, options.trustEventLineItems ?? false)
  return { fulfillment, retrieve, grantCredits, logger }
}

describe('CheckoutFulfillment', function fulfillmentSuite() {
  it('retrieves the session with line items and grants the pack once keyed by session id', async function testGrant() {
    const { fulfillment, retrieve, grantCredits } = setup()

    const outcome = await fulfillment.fulfill(buildSession({ amount_total: 1, line_items: undefined }))

    expect(outcome).toBe('granted')
    expect(retrieve).toHaveBeenCalledWith('cs_test_1', { expand: ['line_items'] })
    expect(grantCredits).toHaveBeenCalledTimes(1)
    expect(grantCredits).toHaveBeenCalledWith({
      userId: 'user-1',
      amount: 4500,
      creditsGranted: 10,
      stripeSourceId: 'cs_test_1',
      sourceType: 'checkout_session',
    })
  })

  it('leaves stripePaymentIntentId unset so the old payment-intent unique index cannot fire', async function testNoPaymentIntentId() {
    const { fulfillment, grantCredits } = setup()

    await fulfillment.fulfill(buildSession())

    expect(grantCredits.mock.calls[0][0]).not.toHaveProperty('stripePaymentIntentId')
  })

  it('treats the idempotency conflict as a duplicate and does not log an error', async function testDuplicate() {
    const { fulfillment, grantCredits, logger } = setup()
    grantCredits.mockRejectedValue(new CreditIdempotencyConflictError())

    expect(await fulfillment.fulfill(buildSession())).toBe('duplicate')
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith('checkout.session.idempotent_duplicate', expect.objectContaining({ sessionId: 'cs_test_1' }))
  })

  it('ignores event line items and retrieves in production configuration', async function testProductionRetrieves() {
    const forged = buildSession({ line_items: { object: 'list', data: [{ price: { lookup_key: 'mako_credits_20' }, quantity: 1 }] }, amount_total: 8000 })
    const { fulfillment, retrieve, grantCredits } = setup({ trustEventLineItems: false })

    await fulfillment.fulfill(forged)

    expect(retrieve).toHaveBeenCalledTimes(1)
    expect(grantCredits).toHaveBeenCalledWith(expect.objectContaining({ creditsGranted: 10, amount: 4500 }))
  })

  it('uses event line items without retrieving when local trust is enabled', async function testLocalSeam() {
    const { fulfillment, retrieve, grantCredits } = setup({ trustEventLineItems: true })

    await fulfillment.fulfill(buildSession())

    expect(retrieve).not.toHaveBeenCalled()
    expect(grantCredits).toHaveBeenCalledTimes(1)
  })

  it('still retrieves when local trust is enabled but the event has no line items', async function testLocalFallback() {
    const { fulfillment, retrieve } = setup({ trustEventLineItems: true })

    await fulfillment.fulfill(buildSession({ line_items: undefined }))

    expect(retrieve).toHaveBeenCalledTimes(1)
  })

  it('propagates Stripe retrieval errors so the webhook returns 5xx', async function testStripeError() {
    const { fulfillment, retrieve, grantCredits } = setup()
    retrieve.mockRejectedValue(new Error('stripe down'))

    await expect(fulfillment.fulfill(buildSession())).rejects.toThrow('stripe down')
    expect(grantCredits).not.toHaveBeenCalled()
  })

  it('propagates database errors from the grant', async function testDatabaseError() {
    const { fulfillment, grantCredits } = setup()
    grantCredits.mockRejectedValue(new Error('db down'))

    await expect(fulfillment.fulfill(buildSession())).rejects.toThrow('db down')
  })

  it('acknowledges a session that is not paid on retrieval without granting', async function testRetrievedUnpaid() {
    const { fulfillment, grantCredits, logger } = setup({ retrieved: buildSession({ payment_status: 'unpaid' }) })

    expect(await fulfillment.fulfill(buildSession())).toBe('awaiting_payment')
    expect(grantCredits).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  describe('unfulfillable sessions', function unfulfillableSuite() {
    const cases: Array<[string, SessionOverrides]> = [
      ['amount mismatch', { amount_total: 100 }],
      ['currency mismatch', { currency: 'eur' }],
      ['unknown lookup key', { line_items: { data: [{ price: { lookup_key: 'mako_credits_999' } }] } }],
      ['missing lookup key', { line_items: { data: [{ price: { lookup_key: null } }] } }],
      ['no line items', { line_items: { data: [] } }],
      ['multiple line items', { line_items: { data: [{ price: { lookup_key: 'mako_credits_10' } }, { price: { lookup_key: 'mako_credits_5' } }] } }],
      ['missing client_reference_id', { client_reference_id: null }],
      ['user mismatch with metadata', { metadata: { user_id: 'someone-else' } }],
    ]

    it.each(cases)('%s grants nothing and logs checkout.session.unfulfillable with identifiers', async function testCase(_name, overrides) {
      const { fulfillment, grantCredits, logger } = setup({ retrieved: buildSession(overrides) })

      expect(await fulfillment.fulfill(buildSession())).toBe('unfulfillable')

      expect(grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'checkout.session.unfulfillable',
        expect.objectContaining({
          sessionId: 'cs_test_1',
          paymentIntentId: 'pi_1',
          customerId: 'cus_1',
          amountTotal: expect.anything(),
        }),
      )
    })

    it('logs the lookup key and expected amount', async function testLogFields() {
      const { fulfillment, logger } = setup({ retrieved: buildSession({ amount_total: 100 }) })

      await fulfillment.fulfill(buildSession())

      expect(logger.error).toHaveBeenCalledWith(
        'checkout.session.unfulfillable',
        expect.objectContaining({ lookupKey: 'mako_credits_10', expectedAmount: 4500, currency: 'usd', reason: 'amount_mismatch' }),
      )
    })

    it('treats a missing ledger account as unfulfillable', async function testMissingAccount() {
      const { fulfillment, grantCredits, logger } = setup()
      grantCredits.mockRejectedValue(new CreditAccountNotFoundError())

      expect(await fulfillment.fulfill(buildSession())).toBe('unfulfillable')
      expect(logger.error).toHaveBeenCalledWith('checkout.session.unfulfillable', expect.objectContaining({ reason: 'user_not_found' }))
    })
  })
})
