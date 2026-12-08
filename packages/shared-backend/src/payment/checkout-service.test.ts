import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import { buildCheckoutSessionParams, CheckoutService } from './checkout-service'
import type { PriceResolver } from './price-resolver'
import type { StripeCustomerService } from './stripe-customer-service'
import {
  CatalogPriceMissingError,
  CheckoutConfigurationError,
  CheckoutSessionNotFoundError,
  PaymentPackageNotFoundError,
  SubscriptionExistsError,
} from './types'

const userId = 'user-1'
const origin = 'https://app.example.com'

function setup(options: { origin?: string | undefined; retrieveImpl?: () => Promise<unknown> } = {}) {
  const create = vi.fn().mockResolvedValue({ id: 'cs_test_1', client_secret: 'cs_secret_1' })
  const retrieve = vi.fn(options.retrieveImpl ?? (async () => ({ id: 'cs_test_1' })))
  const stripe = { checkout: { sessions: { create, retrieve } } } as unknown as Stripe
  const getOrCreateStripeCustomer = vi.fn().mockResolvedValue('cus_1')
  const customers = { getOrCreateStripeCustomer } as unknown as StripeCustomerService
  const resolvePrice = vi.fn().mockResolvedValue({ id: 'price_10' })
  const prices: PriceResolver = { resolvePrice }
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const frontendOrigin = 'origin' in options ? options.origin : origin
  const hasTransactionForSource = vi.fn().mockResolvedValue(false)
  const credits = { hasTransactionForSource }
  const findLiveByUser = vi.fn().mockResolvedValue(null)
  const service = new CheckoutService(stripe, customers, prices, logger, frontendOrigin, credits, { findLiveByUser })
  return { service, findLiveByUser, create, retrieve, hasTransactionForSource, getOrCreateStripeCustomer, resolvePrice, logger }
}

describe('buildCheckoutSessionParams', function buildParamsSuite() {
  const base = {
    customerId: 'cus_1',
    userId,
    lookupKey: 'mako_credits_10',
    kind: 'credit_pack',
    lineItems: [{ price: 'price_10', quantity: 1 }],
    returnUrl: 'https://app.example.com/billing?session_id={CHECKOUT_SESSION_ID}',
  }

  it('builds the full payment-mode session with metadata mirrored onto the payment intent', function testPayment() {
    expect(buildCheckoutSessionParams({ ...base, mode: 'payment' })).toEqual({
      ui_mode: 'form',
      mode: 'payment',
      customer: 'cus_1',
      line_items: [{ price: 'price_10', quantity: 1 }],
      client_reference_id: userId,
      metadata: { user_id: userId, lookup_key: 'mako_credits_10', kind: 'credit_pack' },
      payment_intent_data: { metadata: { user_id: userId, lookup_key: 'mako_credits_10', kind: 'credit_pack' } },
      return_url: base.returnUrl,
      integration_identifier: 'mako_billing_form',
      saved_payment_method_options: { payment_method_save: 'enabled' },
    })
  })

  it('mirrors metadata onto the subscription and omits payment_intent_data in subscription mode', function testSubscription() {
    const params = buildCheckoutSessionParams({ ...base, mode: 'subscription' })

    expect(params.mode).toBe('subscription')
    expect(params.payment_intent_data).toBeUndefined()
    expect(params.subscription_data).toEqual({
      billing_mode: { type: 'flexible' },
      metadata: { user_id: userId, lookup_key: 'mako_credits_10', kind: 'credit_pack' },
    })
  })

  it('does not send payment_method_save in subscription mode, where the card is always saved', function testNoSave() {
    expect(buildCheckoutSessionParams({ ...base, mode: 'subscription' })).not.toHaveProperty('saved_payment_method_options')
  })

  it('never sends billing_mode in payment mode', function testPaymentNoBillingMode() {
    expect(buildCheckoutSessionParams({ ...base, mode: 'payment' })).not.toHaveProperty('subscription_data')
  })

  it('never enables automatic tax', function testNoTax() {
    expect(buildCheckoutSessionParams({ ...base, mode: 'payment' })).not.toHaveProperty('automatic_tax')
  })
})

describe('CheckoutService.createCheckoutSession', function createSuite() {
  it('creates a form-mode session for the resolved price and returns the client secret', async function testCreate() {
    const { service, create, getOrCreateStripeCustomer, resolvePrice } = setup()

    const result = await service.createCheckoutSession(userId, 'mako_credits_10')

    expect(result).toEqual({ client_secret: 'cs_secret_1' })
    expect(getOrCreateStripeCustomer).toHaveBeenCalledWith(userId)
    expect(resolvePrice).toHaveBeenCalledWith('mako_credits_10')
    expect(create).toHaveBeenCalledTimes(1)
    const [params, requestOptions] = create.mock.calls[0]
    expect(params).toEqual(
      buildCheckoutSessionParams({
        mode: 'payment',
        customerId: 'cus_1',
        userId,
        lookupKey: 'mako_credits_10',
        kind: 'credit_pack',
        lineItems: [{ price: 'price_10', quantity: 1 }],
        returnUrl: 'https://app.example.com/billing?session_id={CHECKOUT_SESSION_ID}',
      }),
    )
    expect(requestOptions).toEqual({ idempotencyKey: expect.stringMatching(/^checkout-session:user-1:mako_credits_10:.+/) })
  })

  it('creates a subscription-mode session for a plan key with flexible billing and subscription metadata', async function testPlan() {
    const { service, create, resolvePrice, findLiveByUser } = setup()

    const result = await service.createCheckoutSession(userId, 'mako_plan_practice_monthly')

    expect(result).toEqual({ client_secret: 'cs_secret_1' })
    expect(findLiveByUser).toHaveBeenCalledWith(userId)
    expect(resolvePrice).toHaveBeenCalledWith('mako_plan_practice_monthly')
    const [params, requestOptions] = create.mock.calls[0]
    expect(params.mode).toBe('subscription')
    expect(params.line_items).toEqual([{ price: 'price_10', quantity: 1 }])
    expect(params.subscription_data).toEqual({
      billing_mode: { type: 'flexible' },
      metadata: { user_id: userId, lookup_key: 'mako_plan_practice_monthly', kind: 'subscription_plan' },
    })
    expect(params.payment_intent_data).toBeUndefined()
    expect(requestOptions).toEqual({
      idempotencyKey: expect.stringMatching(/^checkout-session:user-1:mako_plan_practice_monthly:.+/),
    })
  })

  it('throws SubscriptionExistsError for a plan key when the user has a live subscription, before Stripe', async function testExists() {
    const { service, create, findLiveByUser, getOrCreateStripeCustomer, resolvePrice } = setup()
    findLiveByUser.mockResolvedValue({ id: 'sub_1' })

    await expect(service.createCheckoutSession(userId, 'mako_plan_intensive_monthly')).rejects.toBeInstanceOf(
      SubscriptionExistsError,
    )
    expect(getOrCreateStripeCustomer).not.toHaveBeenCalled()
    expect(resolvePrice).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('lets a user with a live subscription still buy a pack without reading subscription state', async function testPackUnaffected() {
    const { service, create, findLiveByUser } = setup()
    findLiveByUser.mockResolvedValue({ id: 'sub_1' })

    await service.createCheckoutSession(userId, 'mako_credits_10')

    expect(findLiveByUser).not.toHaveBeenCalled()
    expect(create.mock.calls[0][0].mode).toBe('payment')
    expect(create.mock.calls[0][0]).not.toHaveProperty('subscription_data')
  })

  it('does not log a subscription conflict as a create failure', async function testConflictNotLogged() {
    const { service, findLiveByUser, logger } = setup()
    findLiveByUser.mockResolvedValue({ id: 'sub_1' })

    await expect(service.createCheckoutSession(userId, 'mako_plan_practice_monthly')).rejects.toBeInstanceOf(
      SubscriptionExistsError,
    )
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('builds the return URL from the configured origin without a doubled slash', async function testTrailingSlash() {
    const { service, create } = setup({ origin: 'https://app.example.com/' })

    await service.createCheckoutSession(userId, 'mako_credits_5')

    expect(create.mock.calls[0][0].return_url).toBe('https://app.example.com/billing?session_id={CHECKOUT_SESSION_ID}')
  })

  it('rejects an unknown lookup key before touching Stripe', async function testUnknownKey() {
    const { service, create, getOrCreateStripeCustomer } = setup()

    await expect(service.createCheckoutSession(userId, 'nope')).rejects.toBeInstanceOf(PaymentPackageNotFoundError)
    expect(getOrCreateStripeCustomer).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('fails with a configuration error when FRONTEND_ORIGIN is unset or blank', async function testNoOrigin() {
    for (const missing of [undefined, '  ']) {
      const { service, create } = setup({ origin: missing })

      await expect(service.createCheckoutSession(userId, 'mako_credits_10')).rejects.toBeInstanceOf(
        CheckoutConfigurationError,
      )
      expect(create).not.toHaveBeenCalled()
    }
  })

  it('propagates a missing Stripe price and logs the failure without the client secret', async function testMissingPrice() {
    const { service, resolvePrice, logger } = setup()
    resolvePrice.mockRejectedValue(new CatalogPriceMissingError('mako_credits_10'))

    await expect(service.createCheckoutSession(userId, 'mako_credits_10')).rejects.toBeInstanceOf(
      CatalogPriceMissingError,
    )
    expect(logger.error).toHaveBeenCalledWith(
      'checkout_session.create_failed',
      expect.objectContaining({ userId, lookupKey: 'mako_credits_10' }),
    )
  })

  it('fails when Stripe returns a session without a client secret', async function testNoSecret() {
    const { service, create } = setup()
    create.mockResolvedValue({ id: 'cs_test_1', client_secret: null })

    await expect(service.createCheckoutSession(userId, 'mako_credits_10')).rejects.toThrow()
  })
})

describe('CheckoutService.getCheckoutSessionStatus', function statusSuite() {
  it('returns only status and payment_status for the owner', async function testOwner() {
    const { service, retrieve } = setup({
      retrieveImpl: async () => ({
        id: 'cs_test_1',
        client_reference_id: userId,
        status: 'complete',
        payment_status: 'paid',
        client_secret: 'secret',
      }),
    })

    const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

    expect(result).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'payment' })
    expect(retrieve).toHaveBeenCalledWith('cs_test_1')
  })

  it('reports fulfilled when a credit transaction exists for the session id', async function testFulfilled() {
    const { service, hasTransactionForSource } = setup({
      retrieveImpl: async () => ({
        id: 'cs_test_1',
        client_reference_id: userId,
        status: 'complete',
        payment_status: 'paid',
        mode: 'payment',
      }),
    })
    hasTransactionForSource.mockResolvedValue(true)

    const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

    expect(result.fulfilled).toBe(true)
    expect(hasTransactionForSource).toHaveBeenCalledWith('cs_test_1')
  })

  describe('subscription-mode sessions', function subscriptionModeSuite() {
    function subscriptionSession(invoice: unknown) {
      return async () => ({
        id: 'cs_test_1',
        client_reference_id: userId,
        status: 'complete',
        payment_status: 'paid',
        mode: 'subscription',
        invoice,
      })
    }

    it('reports mode and looks the ledger up by the invoice id given as a string', async function testInvoiceString() {
      const { service, hasTransactionForSource } = setup({ retrieveImpl: subscriptionSession('in_test_1') })
      hasTransactionForSource.mockResolvedValue(true)

      const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

      expect(result).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' })
      expect(hasTransactionForSource).toHaveBeenCalledWith('in_test_1')
      expect(hasTransactionForSource).not.toHaveBeenCalledWith('cs_test_1')
    })

    it('reads the invoice id from an expanded invoice object', async function testInvoiceObject() {
      const { service, hasTransactionForSource } = setup({ retrieveImpl: subscriptionSession({ id: 'in_test_2' }) })
      hasTransactionForSource.mockResolvedValue(true)

      const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

      expect(result.fulfilled).toBe(true)
      expect(hasTransactionForSource).toHaveBeenCalledWith('in_test_2')
    })

    it('is not fulfilled while the invoice has no ledger row', async function testNoRow() {
      const { service, hasTransactionForSource } = setup({ retrieveImpl: subscriptionSession('in_test_1') })
      hasTransactionForSource.mockResolvedValue(false)

      const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

      expect(result.fulfilled).toBe(false)
    })

    it('is not fulfilled and does no ledger lookup when the invoice is null', async function testInvoiceNull() {
      const { service, hasTransactionForSource } = setup({ retrieveImpl: subscriptionSession(null) })

      const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

      expect(result).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: false, mode: 'subscription' })
      expect(hasTransactionForSource).not.toHaveBeenCalled()
    })

    it('does no ledger lookup for another user\'s subscription session', async function testOwnerFirst() {
      const { service, hasTransactionForSource } = setup({
        retrieveImpl: async () => ({
          id: 'cs_test_1',
          client_reference_id: 'user-2',
          status: 'complete',
          payment_status: 'paid',
          mode: 'subscription',
          invoice: 'in_test_1',
        }),
      })

      await expect(service.getCheckoutSessionStatus(userId, 'cs_test_1')).rejects.toThrow()
      expect(hasTransactionForSource).not.toHaveBeenCalled()
    })
  })

  it('does not query credits for sessions that are not complete and paid', async function testNoLookup() {
    const { service, hasTransactionForSource } = setup({
      retrieveImpl: async () => ({
        id: 'cs_test_1',
        client_reference_id: userId,
        status: 'complete',
        payment_status: 'unpaid',
      }),
    })

    const result = await service.getCheckoutSessionStatus(userId, 'cs_test_1')

    expect(result).toEqual({ status: 'complete', payment_status: 'unpaid', fulfilled: false, mode: 'payment' })
    expect(hasTransactionForSource).not.toHaveBeenCalled()
  })

  it('does not query credits for another user\'s session', async function testNoLookupOtherUser() {
    const { service, hasTransactionForSource } = setup({
      retrieveImpl: async () => ({
        id: 'cs_test_1',
        client_reference_id: 'user-2',
        status: 'complete',
        payment_status: 'paid',
      }),
    })

    await expect(service.getCheckoutSessionStatus(userId, 'cs_test_1')).rejects.toBeInstanceOf(
      CheckoutSessionNotFoundError,
    )
    expect(hasTransactionForSource).not.toHaveBeenCalled()
  })

  it("throws not-found for another user's session", async function testOtherUser() {
    const { service } = setup({
      retrieveImpl: async () => ({ client_reference_id: 'user-2', status: 'open', payment_status: 'unpaid' }),
    })

    await expect(service.getCheckoutSessionStatus(userId, 'cs_test_1')).rejects.toBeInstanceOf(
      CheckoutSessionNotFoundError,
    )
  })

  it('throws not-found when Stripe reports the session does not exist', async function testStripeNotFound() {
    const { service } = setup({
      retrieveImpl: async () => {
        throw Object.assign(new Error('No such checkout.session'), { code: 'resource_missing', statusCode: 404 })
      },
    })

    await expect(service.getCheckoutSessionStatus(userId, 'cs_test_missing')).rejects.toBeInstanceOf(
      CheckoutSessionNotFoundError,
    )
  })

  it('rethrows other Stripe errors', async function testStripeError() {
    const { service } = setup({
      retrieveImpl: async () => {
        throw Object.assign(new Error('boom'), { statusCode: 500 })
      },
    })

    await expect(service.getCheckoutSessionStatus(userId, 'cs_test_1')).rejects.toThrow('boom')
  })

  it('rejects ids that are not checkout session ids without calling Stripe', async function testBadId() {
    const { service, retrieve } = setup()

    await expect(service.getCheckoutSessionStatus(userId, 'cs_test_1/line_items')).rejects.toBeInstanceOf(
      CheckoutSessionNotFoundError,
    )
    await expect(service.getCheckoutSessionStatus(userId, 'pi_123')).rejects.toBeInstanceOf(CheckoutSessionNotFoundError)
    expect(retrieve).not.toHaveBeenCalled()
  })
})
