import { describe, expect, it, vi } from 'vitest'
import { creditPackageListResponseSchema } from '@mako/shared'
import { CREDIT_PACKAGES } from './credit-packages'
import { PaymentService } from './payment-service'
import { CreditIdempotencyConflictError } from '../credit/types'
import { PaymentWebhookSignatureError } from './types'
import { CreditService } from '../credit/credit-service'
import { CreditRepository } from '../credit/credit-repository'
import type { QueryResult, SqlQuery, SqlQueryExecutor } from '../index'
import type { Stripe } from 'stripe'

function createMockStripe(overrides: Partial<Stripe> = {}): Stripe {
  return {
    paymentIntents: { create: vi.fn() },
    customers: { create: vi.fn() },
    webhooks: { constructEventAsync: vi.fn() },
    ...overrides,
  } as unknown as Stripe
}

function createMockCreditService(): CreditService {
  return { grantCredits: vi.fn() } as unknown as CreditService
}

const noopLogger = { info() {}, warn() {}, error() {} }

describe('PaymentService', function paymentServiceSuite() {
  describe('listPackages', function listPackagesSuite() {
    it('returns all packages with correct shapes', function testListPackages() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      const packages = service.listPackages()

      expect(packages).toHaveLength(3)
      expect(packages[0]).toEqual({
        package_id: 'mako_credits_5',
        display_name: '5 Credits',
        amount_cents: 2500,
        credits_granted: 5,
      })
    })
  })

  describe('packages response contract', function packagesContractSuite() {
    it('serves catalog lookup keys inside the unchanged { packages } response shape', function testShape() {
      const service = new PaymentService(createMockStripe(), createMockCreditService(), CREDIT_PACKAGES, noopLogger)

      const body = creditPackageListResponseSchema.parse({ packages: service.listPackages() })

      expect(body.packages.map(function id(p) { return p.package_id })).toEqual(['mako_credits_5', 'mako_credits_10', 'mako_credits_20'])
      expect(Object.keys(body.packages[0]).sort()).toEqual(['amount_cents', 'credits_granted', 'display_name', 'package_id'])
    })
  })

  describe('handleWebhook', function handleWebhookSuite() {
    it('legacy credits_N package ids resolve through the alias map and grant the catalog credits', async function testLegacyAlias() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)
      const event = {
        type: 'payment_intent.succeeded',
        data: { object: { id: 'pi_old', amount_received: 4500, metadata: { package_id: 'credits_10', user_id: 'user-123' } } },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).toHaveBeenCalledWith(expect.objectContaining({
        creditsGranted: 10,
        stripeSourceId: 'pi_old',
        sourceType: 'payment_intent',
      }))
    })

    it('payment_intent.succeeded calls creditService.grantCredits with correct args', async function testSucceededGrantsCredits() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      const event = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_1',
            amount_received: 2500,
            metadata: { package_id: 'mako_credits_5', user_id: 'user-123' },
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).toHaveBeenCalledWith({
        userId: 'user-123',
        amount: 2500,
        creditsGranted: 5,
        stripeSourceId: 'pi_1',
        sourceType: 'payment_intent',
        stripePaymentIntentId: 'pi_1',
      })
    })

    it('legacy payment_intent.succeeded grants once and a replayed event adds no credits', async function testLegacyReplayGrantsOnce() {
      const seenSources = new Set<string>()
      let balance = 0
      const queryExecutor: SqlQueryExecutor = {
        async query<Row>(query: SqlQuery): Promise<QueryResult<Row>> {
          if (query.text.includes('INSERT INTO credit_transactions')) {
            const sourceId = String(query.values[2])
            if (seenSources.has(sourceId)) {
              return { rows: [], rowCount: 0 } as QueryResult<Row>
            }
            seenSources.add(sourceId)
            return {
              rows: [{
                id: query.values[0],
                user_id: query.values[1],
                amount: query.values[5],
                credits_granted: query.values[6],
                status: 'succeeded',
                created_at: '2026-01-01T00:00:00.000Z',
              }],
              rowCount: 1,
            } as QueryResult<Row>
          }
          if (query.text.includes('SET credits = credits + $2')) {
            balance += Number(query.values[1])
            return { rows: [{ id: query.values[0], credits: balance }], rowCount: 1 } as QueryResult<Row>
          }
          return { rows: [], rowCount: 0 } as QueryResult<Row>
        },
      }
      const creditService = new CreditService(new CreditRepository(queryExecutor), queryExecutor)
      const stripe = createMockStripe()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)
      const event = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_replay',
            amount_received: 2500,
            metadata: { package_id: 'credits_5', user_id: 'user-123' },
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')
      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(balance).toBe(5)
    })

    it('idempotent duplicate does not rethrow and does not double-grant', async function testIdempotentDuplicate() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger)

      const event = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_1',
            amount_received: 2500,
            metadata: { package_id: 'credits_5', user_id: 'user-123' },
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)
      vi.mocked(creditService.grantCredits).mockRejectedValue(new CreditIdempotencyConflictError())

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).toHaveBeenCalledTimes(1)
      expect(logger.info).toHaveBeenCalledWith(
        'payment_intent.succeeded.idempotent_duplicate',
        { stripePaymentIntentId: 'pi_1' },
      )
    })

    it('missing metadata logs error and returns without granting', async function testMissingMetadata() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger)

      const event = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_1',
            amount_received: 2500,
            metadata: {},
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'payment_intent.succeeded.missing_metadata',
        { stripePaymentIntentId: 'pi_1' },
      )
    })

    it('unknown package logs error and returns without granting', async function testUnknownPackage() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger)

      const event = {
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_1',
            amount_received: 2500,
            metadata: { package_id: 'unknown', user_id: 'user-123' },
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'payment_intent.succeeded.unknown_package',
        { stripePaymentIntentId: 'pi_1', packageId: 'unknown' },
      )
    })

    it('payment_intent.payment_failed does not call grantCredits and logs error', async function testPaymentFailed() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger)

      const event = {
        type: 'payment_intent.payment_failed',
        data: {
          object: {
            id: 'pi_1',
            metadata: { user_id: 'user-123' },
          },
        },
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue(event as unknown as Stripe.Event)

      await service.handleWebhook('raw-body', 'sig', 'whsec')

      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'payment_intent.payment_failed',
        { stripePaymentIntentId: 'pi_1', userId: 'user-123' },
      )
    })

    it('invalid signature throws PaymentWebhookSignatureError', async function testInvalidSignature() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      vi.mocked(stripe.webhooks.constructEventAsync).mockRejectedValue(new Error('bad signature'))

      await expect(service.handleWebhook('raw-body', 'sig', 'whsec')).rejects.toBeInstanceOf(PaymentWebhookSignatureError)
    })
  })
})

describe('PaymentService checkout webhook dispatch', function checkoutDispatchSuite() {
  function checkoutSession(overrides: Record<string, unknown> = {}) {
    return {
      id: 'cs_test_1',
      mode: 'payment',
      payment_status: 'paid',
      client_reference_id: 'user-1',
      customer: 'cus_1',
      payment_intent: 'pi_1',
      amount_total: 2500,
      currency: 'usd',
      metadata: { user_id: 'user-1', lookup_key: 'mako_credits_5', kind: 'credit_pack' },
      line_items: { data: [{ price: { lookup_key: 'mako_credits_5' }, quantity: 1 }] },
      ...overrides,
    }
  }

  function setupDispatch(type: string, object: Record<string, unknown>) {
    const retrieve = vi.fn().mockResolvedValue(checkoutSession())
    const stripe = createMockStripe({ checkout: { sessions: { retrieve } } } as unknown as Partial<Stripe>)
    const creditService = createMockCreditService()
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({ type, data: { object } } as unknown as Stripe.Event)
    const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger)
    return { service, creditService, logger, retrieve }
  }

  const webhook = (service: PaymentService) => service.handleWebhook('raw-body', 'sig', 'whsec')

  describe('invoice events', function invoiceEventsSuite() {
    function setupInvoiceDispatch(type: string, object: Record<string, unknown>, withFulfillment = true) {
      const stripe = createMockStripe()
      const invoiceFulfillment = {
        fulfill: vi.fn().mockResolvedValue('granted'),
        recordPaymentFailure: vi.fn().mockResolvedValue(undefined),
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({ type, data: { object } } as unknown as Stripe.Event)
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger, {
        invoiceFulfillment: withFulfillment ? (invoiceFulfillment as never) : undefined,
      })
      return { service, invoiceFulfillment, creditService }
    }

    it('invoice.paid is handed to invoice fulfillment', async function testPaid() {
      const { service, invoiceFulfillment } = setupInvoiceDispatch('invoice.paid', { id: 'in_1' })

      await webhook(service)

      expect(invoiceFulfillment.fulfill).toHaveBeenCalledWith({ id: 'in_1' })
      expect(invoiceFulfillment.recordPaymentFailure).not.toHaveBeenCalled()
    })

    it('invoice.payment_failed is handed to the failure logger and never fulfilled', async function testFailed() {
      const { service, invoiceFulfillment } = setupInvoiceDispatch('invoice.payment_failed', { id: 'in_1' })

      await webhook(service)

      expect(invoiceFulfillment.recordPaymentFailure).toHaveBeenCalledWith({ id: 'in_1' })
      expect(invoiceFulfillment.fulfill).not.toHaveBeenCalled()
    })

    it('propagates fulfillment failures so the webhook returns 5xx', async function testPropagates() {
      const { service, invoiceFulfillment } = setupInvoiceDispatch('invoice.paid', { id: 'in_1' })
      invoiceFulfillment.fulfill.mockRejectedValueOnce(new Error('db down'))

      await expect(webhook(service)).rejects.toThrow('db down')
    })

    it('acknowledges invoice events without fulfillment configured', async function testUnconfigured() {
      const { service, creditService } = setupInvoiceDispatch('invoice.paid', { id: 'in_1' }, false)

      await expect(webhook(service)).resolves.toBeUndefined()
      expect(creditService.grantCredits).not.toHaveBeenCalled()
    })
  })

  describe('subscription state events', function subscriptionEventsSuite() {
    function setupSubscriptionDispatch(type: string, object: Record<string, unknown>) {
      const stripe = createMockStripe()
      const subscriptionSync = { syncFromEvent: vi.fn().mockResolvedValue(undefined) }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({ type, data: { object } } as unknown as Stripe.Event)
      const service = new PaymentService(stripe, createMockCreditService(), CREDIT_PACKAGES, { info() {}, warn() {}, error() {} }, {
        subscriptionSync: subscriptionSync as never,
      })
      return { service, subscriptionSync }
    }

    it.each([
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'subscription_schedule.created',
      'subscription_schedule.updated',
      'subscription_schedule.released',
      'subscription_schedule.canceled',
    ])('%s is handed to the subscription sync', async function testDispatch(type) {
      const { service, subscriptionSync } = setupSubscriptionDispatch(type, { id: 'sub_1' })

      await webhook(service)

      expect(subscriptionSync.syncFromEvent).toHaveBeenCalledTimes(1)
      expect(subscriptionSync.syncFromEvent).toHaveBeenCalledWith(expect.objectContaining({ type }))
    })

    it('propagates a sync failure so the webhook returns 5xx', async function testFailure() {
      const { service, subscriptionSync } = setupSubscriptionDispatch('customer.subscription.updated', { id: 'sub_1' })
      subscriptionSync.syncFromEvent.mockRejectedValue(new Error('stripe 503'))

      await expect(webhook(service)).rejects.toThrow('stripe 503')
    })

    it('does not hand unrelated events to the sync', async function testUnrelated() {
      const { service, subscriptionSync } = setupSubscriptionDispatch('customer.subscription.paused', { id: 'sub_1' })

      await webhook(service)

      expect(subscriptionSync.syncFromEvent).not.toHaveBeenCalled()
    })
  })

  it('a paid checkout.session.completed grants the pack once', async function testPaidCompleted() {
    const { service, creditService } = setupDispatch('checkout.session.completed', checkoutSession())

    await webhook(service)

    expect(creditService.grantCredits).toHaveBeenCalledTimes(1)
    expect(creditService.grantCredits).toHaveBeenCalledWith(
      expect.objectContaining({ stripeSourceId: 'cs_test_1', sourceType: 'checkout_session', creditsGranted: 5 }),
    )
  })

  it('an unpaid completed grants nothing, logs awaiting_async_payment at info, and does not retrieve', async function testUnpaid() {
    const { service, creditService, logger, retrieve } = setupDispatch(
      'checkout.session.completed',
      checkoutSession({ payment_status: 'unpaid' }),
    )

    await webhook(service)

    expect(creditService.grantCredits).not.toHaveBeenCalled()
    expect(retrieve).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
    expect(logger.info).toHaveBeenCalledWith('checkout.session.awaiting_async_payment', expect.objectContaining({ sessionId: 'cs_test_1' }))
  })

  it('async_payment_succeeded grants the pack', async function testAsyncSucceeded() {
    const { service, creditService } = setupDispatch('checkout.session.async_payment_succeeded', checkoutSession())

    await webhook(service)

    expect(creditService.grantCredits).toHaveBeenCalledTimes(1)
  })

  it('completed followed by async_payment_succeeded reuses the session id, so the ledger sees one source id', async function testSameSourceId() {
    const { service, creditService } = setupDispatch('checkout.session.completed', checkoutSession())
    await webhook(service)
    const stripe = (service as unknown as { stripe: Stripe }).stripe
    vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({
      type: 'checkout.session.async_payment_succeeded',
      data: { object: checkoutSession() },
    } as unknown as Stripe.Event)
    vi.mocked(creditService.grantCredits).mockRejectedValueOnce(new CreditIdempotencyConflictError())

    await webhook(service)

    const sourceIds = vi.mocked(creditService.grantCredits).mock.calls.map(function id(call) { return call[0].stripeSourceId })
    expect(sourceIds).toEqual(['cs_test_1', 'cs_test_1'])
  })

  it('async_payment_failed logs an error with session and user ids and grants nothing', async function testAsyncFailed() {
    const { service, creditService, logger } = setupDispatch('checkout.session.async_payment_failed', checkoutSession())

    await webhook(service)

    expect(creditService.grantCredits).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith(
      'checkout.session.async_payment_failed',
      expect.objectContaining({ sessionId: 'cs_test_1', userId: 'user-1' }),
    )
  })

  it.each([
    'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed',
  ])('%s with a non-payment mode is acknowledged and ignored', async function testNonPayment(type) {
    const { service, creditService, logger, retrieve } = setupDispatch(type, checkoutSession({ mode: 'subscription' }))

    await webhook(service)

    expect(creditService.grantCredits).not.toHaveBeenCalled()
    expect(retrieve).not.toHaveBeenCalled()
    expect(logger.error).not.toHaveBeenCalled()
  })

  describe('subscription-mode checkout.session.completed', function subscriptionCompletedSuite() {
    function setupSubscriptionCompleted(object: Record<string, unknown>) {
      const retrieve = vi.fn()
      const stripe = createMockStripe({ checkout: { sessions: { retrieve } } } as unknown as Partial<Stripe>)
      const creditService = createMockCreditService()
      const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
      const subscriptionSync = {
        syncFromEvent: vi.fn(),
        syncSubscription: vi.fn().mockResolvedValue('synced'),
      }
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({
        type: 'checkout.session.completed',
        data: { object },
      } as unknown as Stripe.Event)
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, logger, {
        subscriptionSync: subscriptionSync as never,
      })
      return { service, creditService, logger, retrieve, subscriptionSync }
    }

    const subSession = (overrides: Record<string, unknown> = {}) =>
      checkoutSession({
        mode: 'subscription',
        subscription: 'sub_1',
        metadata: { user_id: 'user-1', lookup_key: 'mako_plan_practice_monthly', kind: 'subscription_plan' },
        line_items: { data: [{ price: { lookup_key: 'mako_plan_practice_monthly' }, quantity: 1 }] },
        amount_total: 1500,
        ...overrides,
      })

    it('grants nothing and syncs the session subscription', async function testSync() {
      const { service, creditService, retrieve, subscriptionSync } = setupSubscriptionCompleted(subSession())

      await webhook(service)

      expect(subscriptionSync.syncSubscription).toHaveBeenCalledWith('sub_1')
      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(retrieve).not.toHaveBeenCalled()
    })

    it('syncs an expanded subscription object by its id', async function testExpanded() {
      const { service, subscriptionSync } = setupSubscriptionCompleted(subSession({ subscription: { id: 'sub_9' } }))

      await webhook(service)

      expect(subscriptionSync.syncSubscription).toHaveBeenCalledWith('sub_9')
    })

    it('acknowledges a session without a subscription and grants nothing', async function testNoSubscription() {
      const { service, creditService, logger, subscriptionSync } = setupSubscriptionCompleted(subSession({ subscription: null }))

      await expect(webhook(service)).resolves.toBeUndefined()

      expect(subscriptionSync.syncSubscription).not.toHaveBeenCalled()
      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(logger.info).toHaveBeenCalledWith('checkout.session.subscription_missing', expect.objectContaining({ sessionId: 'cs_test_1' }))
    })

    it('acknowledges an unmapped or unrecognized subscription without throwing', async function testUnmapped() {
      for (const outcome of ['unmapped', 'unrecognized_plan', 'duplicate_live']) {
        const { service, creditService, subscriptionSync } = setupSubscriptionCompleted(subSession())
        subscriptionSync.syncSubscription.mockResolvedValue(outcome)

        await expect(webhook(service)).resolves.toBeUndefined()
        expect(creditService.grantCredits).not.toHaveBeenCalled()
      }
    })

    it('rejects when the sync fails transiently so the webhook returns 5xx', async function testTransient() {
      const { service, creditService, subscriptionSync } = setupSubscriptionCompleted(subSession())
      subscriptionSync.syncSubscription.mockRejectedValue(new Error('stripe 503'))

      await expect(webhook(service)).rejects.toThrow('stripe 503')
      expect(creditService.grantCredits).not.toHaveBeenCalled()
    })

    it('acknowledges the session without sync wiring and grants nothing', async function testNoSyncWiring() {
      const { service, creditService } = setupDispatch('checkout.session.completed', subSession())

      await expect(webhook(service)).resolves.toBeUndefined()
      expect(creditService.grantCredits).not.toHaveBeenCalled()
    })

    it('does not sync on async payment events', async function testAsync() {
      const { service, subscriptionSync } = setupSubscriptionCompleted(subSession())
      const stripe = (service as unknown as { stripe: Stripe }).stripe
      vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({
        type: 'checkout.session.async_payment_succeeded',
        data: { object: subSession() },
      } as unknown as Stripe.Event)

      await webhook(service)

      expect(subscriptionSync.syncSubscription).not.toHaveBeenCalled()
    })
  })

  it('a payment-mode session priced with a plan key never reaches a grant', async function testPlanKeyOnPackPath() {
    const planSession = checkoutSession({
      metadata: { user_id: 'user-1', lookup_key: 'mako_plan_practice_monthly', kind: 'subscription_plan' },
      line_items: { data: [{ price: { lookup_key: 'mako_plan_practice_monthly' }, quantity: 1 }] },
      amount_total: 1500,
    })
    const { service, creditService, logger, retrieve } = setupDispatch('checkout.session.completed', planSession)
    retrieve.mockResolvedValue(planSession)

    await expect(webhook(service)).resolves.toBeUndefined()

    expect(creditService.grantCredits).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith(
      'checkout.session.unfulfillable',
      expect.objectContaining({ reason: 'unknown_lookup_key' }),
    )
  })

  it('an unfulfillable session resolves without throwing and logs the error', async function testUnfulfillable() {
    const { service, creditService, logger } = setupDispatch('checkout.session.completed', checkoutSession())
    const stripe = (service as unknown as { stripe: Stripe }).stripe
    vi.mocked(stripe.checkout.sessions.retrieve).mockResolvedValue(checkoutSession({ amount_total: 1 }) as never)

    await expect(webhook(service)).resolves.toBeUndefined()

    expect(creditService.grantCredits).not.toHaveBeenCalled()
    expect(logger.error).toHaveBeenCalledWith('checkout.session.unfulfillable', expect.objectContaining({ reason: 'amount_mismatch' }))
  })

  it('a Stripe retrieval error rejects so the webhook can return 5xx', async function testStripeError() {
    const { service, retrieve } = setupDispatch('checkout.session.completed', checkoutSession())
    retrieve.mockRejectedValue(new Error('stripe down'))

    await expect(webhook(service)).rejects.toThrow('stripe down')
  })

  it('a database error rejects so the webhook can return 5xx', async function testDatabaseError() {
    const { service, creditService } = setupDispatch('checkout.session.completed', checkoutSession())
    vi.mocked(creditService.grantCredits).mockRejectedValue(new Error('db down'))

    await expect(webhook(service)).rejects.toThrow('db down')
  })

  it('production configuration ignores event line items and retrieves', async function testProductionRetrieves() {
    const { service, retrieve } = setupDispatch('checkout.session.completed', checkoutSession())

    await webhook(service)

    expect(retrieve).toHaveBeenCalledWith('cs_test_1', { expand: ['line_items'] })
  })

  it('local configuration uses event line items without retrieving', async function testLocalSeam() {
    const stripe = createMockStripe({ checkout: { sessions: { retrieve: vi.fn() } } } as unknown as Partial<Stripe>)
    const creditService = createMockCreditService()
    vi.mocked(stripe.webhooks.constructEventAsync).mockResolvedValue({
      type: 'checkout.session.completed',
      data: { object: checkoutSession() },
    } as unknown as Stripe.Event)
    const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger, { trustEventLineItems: true })

    await webhook(service)

    expect(stripe.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(creditService.grantCredits).toHaveBeenCalledTimes(1)
  })

  describe('legacy payment_intent.succeeded filter', function legacyFilterSuite() {
    it('a Checkout-created PaymentIntent (lookup_key and kind, no package_id) is acknowledged without a grant or error log', async function testCheckoutIntent() {
      const { service, creditService, logger } = setupDispatch('payment_intent.succeeded', {
        id: 'pi_1',
        amount_received: 2500,
        metadata: { user_id: 'user-1', lookup_key: 'mako_credits_5', kind: 'credit_pack' },
      })

      await webhook(service)

      expect(creditService.grantCredits).not.toHaveBeenCalled()
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('a legacy PaymentIntent with package_id still grants once', async function testLegacyStillGrants() {
      const { service, creditService, logger } = setupDispatch('payment_intent.succeeded', {
        id: 'pi_old',
        amount_received: 2500,
        metadata: { package_id: 'credits_5', user_id: 'user-1' },
      })

      await webhook(service)

      expect(creditService.grantCredits).toHaveBeenCalledTimes(1)
      expect(creditService.grantCredits).toHaveBeenCalledWith(
        expect.objectContaining({ stripeSourceId: 'pi_old', sourceType: 'payment_intent' }),
      )
      expect(logger.error).not.toHaveBeenCalled()
    })
  })
})
