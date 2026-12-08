import type { CheckoutSessionStatusResponse, CreateCheckoutSessionResponse } from '@mako/shared'
import type { Stripe } from 'stripe'
import { findCatalogItem } from './catalog'
import type { PriceResolver } from './price-resolver'
import type { StripeCustomerService } from './stripe-customer-service'
import {
  CheckoutConfigurationError,
  CheckoutSessionNotFoundError,
  PaymentPackageNotFoundError,
  SubscriptionExistsError,
  type PaymentServiceLogger,
} from './types'
import type { SubscriptionRepository } from './subscription-repository'

const INTEGRATION_IDENTIFIER = 'mako_billing_form'
const CHECKOUT_SESSION_ID_PATTERN = /^cs_[A-Za-z0-9_]+$/

/** Read-only lookup into the credit ledger, keyed by the Checkout Session id. */
export type CheckoutFulfillmentLookup = {
  hasTransactionForSource(stripeSourceId: string): Promise<boolean>
}

type CheckoutLineItem = { price: string; quantity: number }

export type CheckoutSessionParamsInput = {
  mode: 'payment' | 'subscription'
  customerId: string
  userId: string
  lookupKey: string
  kind: string
  lineItems: CheckoutLineItem[]
  returnUrl: string
}

/** Read-only lookup of the user's live subscription, used to block a second one. */
export type LiveSubscriptionLookup = Pick<SubscriptionRepository, 'findLiveByUser'>

/**
 * Builds the embedded Checkout Session parameters shared by one-time packs and
 * subscriptions. Metadata is mirrored onto the PaymentIntent (payment mode) or
 * the Subscription so later webhooks can attribute the charge to the user.
 * Automatic tax is deliberately absent; tax is monitored only.
 */
export function buildCheckoutSessionParams(input: CheckoutSessionParamsInput): Stripe.Checkout.SessionCreateParams {
  const metadata = { user_id: input.userId, lookup_key: input.lookupKey, kind: input.kind }
  return {
    ui_mode: 'form',
    mode: input.mode,
    customer: input.customerId,
    line_items: input.lineItems,
    client_reference_id: input.userId,
    metadata,
    // Subscription mode always saves the card for renewals, so the save opt-in is only for packs.
    ...(input.mode === 'payment'
      ? {
          payment_intent_data: { metadata },
          saved_payment_method_options: { payment_method_save: 'enabled' as const },
        }
      : { subscription_data: { billing_mode: { type: 'flexible' as const }, metadata } }),
    return_url: input.returnUrl,
    integration_identifier: INTEGRATION_IDENTIFIER,
  }
}

export class CheckoutService {
  constructor(
    private readonly stripe: Stripe,
    private readonly customers: StripeCustomerService,
    private readonly prices: PriceResolver,
    private readonly logger: PaymentServiceLogger,
    private readonly frontendOrigin: string | undefined,
    private readonly credits: CheckoutFulfillmentLookup,
    private readonly subscriptions: LiveSubscriptionLookup,
  ) {}

  async createCheckoutSession(userId: string, lookupKey: string): Promise<CreateCheckoutSessionResponse> {
    try {
      return await this.createSession(userId, lookupKey)
    } catch (error) {
      if (!(error instanceof PaymentPackageNotFoundError || error instanceof SubscriptionExistsError)) {
        this.logger.error('checkout_session.create_failed', {
          userId,
          lookupKey,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      throw error
    }
  }

  async getCheckoutSessionStatus(userId: string, sessionId: string): Promise<CheckoutSessionStatusResponse> {
    if (!CHECKOUT_SESSION_ID_PATTERN.test(sessionId)) {
      throw new CheckoutSessionNotFoundError()
    }

    let session: Stripe.Checkout.Session
    try {
      session = await this.stripe.checkout.sessions.retrieve(sessionId)
    } catch (error) {
      if (isStripeResourceMissing(error)) {
        throw new CheckoutSessionNotFoundError()
      }
      throw error
    }

    if (session.client_reference_id !== userId) {
      throw new CheckoutSessionNotFoundError()
    }
    const status = session.status ?? 'open'
    const mode = session.mode === 'subscription' ? 'subscription' : 'payment'
    const isPaidAndComplete = status === 'complete' && session.payment_status === 'paid'
    // A pack grant is recorded under the session id; a plan's first grant is
    // recorded under the paid invoice id (null until the invoice exists).
    const sourceId = mode === 'subscription' ? readInvoiceId(session.invoice) : session.id
    const fulfilled =
      (mode === 'subscription' || session.mode === 'payment') && isPaidAndComplete && sourceId
        ? await this.credits.hasTransactionForSource(sourceId)
        : false
    return { status, payment_status: session.payment_status, fulfilled, mode }
  }

  private async createSession(userId: string, lookupKey: string): Promise<CreateCheckoutSessionResponse> {
    const item = findCatalogItem(lookupKey)
    if (!item) {
      throw new PaymentPackageNotFoundError()
    }
    if (item.kind === 'subscription_plan' && (await this.subscriptions.findLiveByUser(userId))) {
      throw new SubscriptionExistsError()
    }
    const returnUrl = this.buildReturnUrl()
    const customerId = await this.customers.getOrCreateStripeCustomer(userId)
    const price = await this.prices.resolvePrice(item.lookup_key)

    const session = await this.stripe.checkout.sessions.create(
      buildCheckoutSessionParams({
        mode: item.kind === 'subscription_plan' ? 'subscription' : 'payment',
        customerId,
        userId,
        lookupKey: item.lookup_key,
        kind: item.kind,
        lineItems: [{ price: price.id, quantity: 1 }],
        returnUrl,
      }),
      { idempotencyKey: `checkout-session:${userId}:${item.lookup_key}:${crypto.randomUUID()}` },
    )
    if (!session.client_secret) {
      throw new Error(`Stripe returned checkout session ${session.id} without a client secret.`)
    }
    this.logger.info('checkout_session.created', { userId, lookupKey: item.lookup_key, sessionId: session.id })
    return { client_secret: session.client_secret }
  }

  private buildReturnUrl(): string {
    const origin = this.frontendOrigin?.trim()
    if (!origin) {
      throw new CheckoutConfigurationError('FRONTEND_ORIGIN is not configured; cannot build the checkout return URL.')
    }
    return `${origin.replace(/\/+$/, '')}/billing?session_id={CHECKOUT_SESSION_ID}`
  }
}

function isStripeResourceMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'resource_missing'
}

function readInvoiceId(invoice: Stripe.Checkout.Session['invoice']): string | undefined {
  if (!invoice) {
    return undefined
  }
  return typeof invoice === 'string' ? invoice : invoice.id
}
