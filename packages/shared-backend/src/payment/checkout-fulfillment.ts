import type { Stripe } from 'stripe'
import type { CreditService } from '../credit/credit-service'
import { CreditAccountNotFoundError, CreditIdempotencyConflictError } from '../credit/types'
import { findCatalogItem } from './catalog'
import type { PaymentServiceLogger } from './types'

export type CheckoutFulfillmentOutcome = 'granted' | 'duplicate' | 'unfulfillable' | 'awaiting_payment'

type UnfulfillableReason =
  | 'missing_user'
  | 'user_mismatch'
  | 'line_item_count'
  | 'missing_lookup_key'
  | 'unknown_lookup_key'
  | 'amount_mismatch'
  | 'currency_mismatch'
  | 'user_not_found'

/**
 * Seam for loading the session a grant is based on. Production always retrieves
 * it from Stripe with line items expanded; the event payload is only used when
 * `trustEventLineItems` is set (local fakes, where `STRIPE_API_BASE_URL` is set).
 */
export async function retrieveCheckoutSession(
  stripe: Stripe,
  eventSession: Stripe.Checkout.Session,
  trustEventLineItems: boolean,
): Promise<Stripe.Checkout.Session> {
  if (trustEventLineItems && eventSession.line_items?.data) {
    return eventSession
  }
  return stripe.checkout.sessions.retrieve(eventSession.id, { expand: ['line_items'] })
}

export class CheckoutFulfillment {
  constructor(
    private readonly stripe: Stripe,
    private readonly creditService: CreditService,
    private readonly logger: PaymentServiceLogger,
    private readonly trustEventLineItems: boolean,
  ) {}

  /**
   * Grants the pack for a paid payment-mode session, keyed by the session id so
   * `completed`, `async_payment_succeeded`, and replays can never grant twice.
   * Stripe and database failures propagate so the webhook returns 5xx and
   * Stripe retries; unfulfillable sessions are logged and acknowledged.
   *
   * `stripePaymentIntentId` is deliberately not passed: the ledger's older
   * unique index on it would raise a unique violation instead of the
   * idempotent duplicate path when the PaymentIntent is already recorded.
   */
  async fulfill(eventSession: Stripe.Checkout.Session): Promise<CheckoutFulfillmentOutcome> {
    const session = await retrieveCheckoutSession(this.stripe, eventSession, this.trustEventLineItems)

    if (session.payment_status !== 'paid') {
      this.logger.info('checkout.session.awaiting_async_payment', { sessionId: session.id })
      return 'awaiting_payment'
    }

    const userId = session.client_reference_id
    if (!userId) {
      return this.unfulfillable(session, 'missing_user')
    }
    if (session.metadata?.user_id !== userId) {
      return this.unfulfillable(session, 'user_mismatch')
    }

    const lineItems = session.line_items?.data ?? []
    if (lineItems.length !== 1) {
      return this.unfulfillable(session, 'line_item_count')
    }
    const lookupKey = lineItems[0].price?.lookup_key
    if (!lookupKey) {
      return this.unfulfillable(session, 'missing_lookup_key')
    }
    const item = findCatalogItem(lookupKey)
    if (!item || item.kind !== 'credit_pack') {
      return this.unfulfillable(session, 'unknown_lookup_key')
    }
    if (session.amount_total !== item.amount_cents) {
      return this.unfulfillable(session, 'amount_mismatch', item.amount_cents)
    }
    if (session.currency !== item.currency) {
      return this.unfulfillable(session, 'currency_mismatch', item.amount_cents)
    }

    try {
      await this.creditService.grantCredits({
        userId,
        amount: item.amount_cents,
        creditsGranted: item.credits_granted,
        stripeSourceId: session.id,
        sourceType: 'checkout_session',
      })
    } catch (error) {
      if (error instanceof CreditIdempotencyConflictError) {
        this.logger.info('checkout.session.idempotent_duplicate', { sessionId: session.id, userId })
        return 'duplicate'
      }
      if (error instanceof CreditAccountNotFoundError) {
        return this.unfulfillable(session, 'user_not_found', item.amount_cents)
      }
      throw error
    }

    this.logger.info('checkout.session.credits_granted', {
      sessionId: session.id,
      userId,
      lookupKey: item.lookup_key,
      creditsGranted: item.credits_granted,
    })
    return 'granted'
  }

  private unfulfillable(
    session: Stripe.Checkout.Session,
    reason: UnfulfillableReason,
    expectedAmount?: number,
  ): 'unfulfillable' {
    this.logger.error('checkout.session.unfulfillable', {
      reason,
      sessionId: session.id,
      paymentIntentId: idOf(session.payment_intent),
      customerId: idOf(session.customer),
      userId: session.client_reference_id ?? null,
      metadataUserId: session.metadata?.user_id ?? null,
      lookupKey: session.line_items?.data[0]?.price?.lookup_key ?? session.metadata?.lookup_key ?? null,
      amountTotal: session.amount_total,
      expectedAmount: expectedAmount ?? null,
      currency: session.currency,
    })
    return 'unfulfillable'
  }
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) {
    return null
  }
  return typeof value === 'string' ? value : value.id
}
