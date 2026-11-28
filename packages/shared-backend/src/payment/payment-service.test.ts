import { describe, expect, it, vi } from 'vitest'
import { creditPackageListResponseSchema } from '@mako/shared'
import { CREDIT_PACKAGES } from './credit-packages'
import { PaymentService } from './payment-service'
import { CreditIdempotencyConflictError } from '../credit/types'
import {
  PaymentPackageNotFoundError,
  PaymentUnauthorizedError,
  PaymentWebhookSignatureError,
} from './types'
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

const noopLogger = { info() {}, error() {} }
const session = { userId: 'user-123', email: 'a@b.com' }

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

  describe('createPaymentIntent', function createPaymentIntentSuite() {
    it('throws PaymentUnauthorizedError when session is null', async function testUnauthorized() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      await expect(service.createPaymentIntent(null, 'mako_credits_5')).rejects.toBeInstanceOf(PaymentUnauthorizedError)
    })

    it('throws PaymentPackageNotFoundError for unknown package_id', async function testUnknownPackage() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      await expect(service.createPaymentIntent(session, 'unknown')).rejects.toBeInstanceOf(PaymentPackageNotFoundError)
    })

    it('calls stripe.paymentIntents.create with correct amount, currency, and metadata', async function testCreateIntent() {
      const stripe = createMockStripe()
      const creditService = createMockCreditService()
      const service = new PaymentService(stripe, creditService, CREDIT_PACKAGES, noopLogger)

      const mockPaymentIntent = { id: 'pi_123', client_secret: 'secret_123' }
      vi.mocked(stripe.paymentIntents.create).mockResolvedValue(mockPaymentIntent as any)

      const result = await service.createPaymentIntent(session, 'mako_credits_5')

      expect(stripe.paymentIntents.create).toHaveBeenCalledWith({
        amount: 2500,
        currency: 'usd',
        metadata: {
          package_id: 'mako_credits_5',
          user_id: 'user-123',
        },
      })
      expect(result).toEqual({ client_secret: 'secret_123' })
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
      const logger = { info: vi.fn(), error: vi.fn() }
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
      const logger = { info: vi.fn(), error: vi.fn() }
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
      const logger = { info: vi.fn(), error: vi.fn() }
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
      const logger = { info: vi.fn(), error: vi.fn() }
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
