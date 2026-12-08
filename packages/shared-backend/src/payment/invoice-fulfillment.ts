import type { Stripe } from 'stripe'
import type { CreditService } from '../credit/credit-service'
import { CreditAccountNotFoundError, CreditIdempotencyConflictError } from '../credit/types'
import { findCatalogItem, type SubscriptionPlanItem } from './catalog'
import { resolveSubscriptionUser, type SubscriptionUserLookup } from './subscription-user-resolver'
import type { PaymentServiceLogger } from './types'

export type InvoiceFulfillmentOutcome = 'granted' | 'duplicate' | 'unfulfillable' | 'ignored'

type UnfulfillableReason =
  | 'lines_paginated'
  | 'line_count'
  | 'missing_price'
  | 'unknown_lookup_key'
  | 'amount_mismatch'
  | 'currency_mismatch'
  | 'missing_subscription'
  | 'missing_customer'
  | 'missing_metadata'
  | 'customer_unknown'
  | 'user_mismatch'
  | 'user_not_found'

const GRANTING_BILLING_REASONS: readonly string[] = ['subscription_create', 'subscription_cycle']

// Module scope lives as long as the Worker isolate. A price's lookup key can change
// only by transferring it, which the catalog sync script never does.
const isolateLookupKeyCache = new Map<string, string | null>()

/**
 * Seam for loading the invoice a grant is based on. Production always retrieves it
 * from Stripe (lines come with it); the event payload is only used when
 * `trustEventPayload` is set (local fakes, where `STRIPE_API_BASE_URL` is set).
 */
export async function retrieveInvoice(
  stripe: Stripe,
  eventInvoice: Stripe.Invoice,
  trustEventPayload: boolean,
): Promise<Stripe.Invoice> {
  if (trustEventPayload && eventInvoice.lines?.data) {
    return eventInvoice
  }
  return stripe.invoices.retrieve(eventInvoice.id as string)
}

export class InvoiceFulfillment {
  constructor(
    private readonly stripe: Stripe,
    private readonly creditService: CreditService,
    private readonly userLookup: SubscriptionUserLookup,
    private readonly logger: PaymentServiceLogger,
    private readonly trustEventPayload: boolean,
    private readonly lookupKeyCache: Map<string, string | null> = isolateLookupKeyCache,
  ) {}

  /**
   * Grants the plan's credits for a paid first or renewal invoice, keyed by the
   * invoice id so replays can never grant twice. Other billing reasons (plan
   * changes, manual invoices) grant nothing. Stripe and database failures
   * propagate so the webhook returns 5xx and Stripe retries; unfulfillable
   * invoices are logged at error level and acknowledged.
   *
   * `stripePaymentIntentId` is deliberately not passed, matching checkout
   * fulfillment: the invoice id is the only idempotency key.
   */
  async fulfill(eventInvoice: Stripe.Invoice): Promise<InvoiceFulfillmentOutcome> {
    const invoice = await retrieveInvoice(this.stripe, eventInvoice, this.trustEventPayload)

    if (!invoice.billing_reason || !GRANTING_BILLING_REASONS.includes(invoice.billing_reason)) {
      this.logIgnored(invoice)
      return 'ignored'
    }

    const subscriptionId = subscriptionIdOf(invoice)
    const customerId = idOf(invoice.customer)
    if (invoice.lines.has_more) {
      return this.unfulfillable(invoice, 'lines_paginated')
    }
    const subscriptionLines = invoice.lines.data.filter(function isSubscriptionLine(line) {
      return line.parent?.type === 'subscription_item_details'
    })
    if (subscriptionLines.length !== 1) {
      return this.unfulfillable(invoice, 'line_count')
    }
    const price = subscriptionLines[0].pricing?.price_details?.price
    const priceId = idOf(price)
    if (!priceId) {
      return this.unfulfillable(invoice, 'missing_price')
    }

    const lookupKey = await this.lookupKeyOf(priceId, price)
    const item = lookupKey ? findCatalogItem(lookupKey) : undefined
    if (!item || item.kind !== 'subscription_plan') {
      return this.unfulfillable(invoice, 'unknown_lookup_key', lookupKey)
    }
    if (invoice.amount_paid !== item.amount_cents) {
      return this.unfulfillable(invoice, 'amount_mismatch', lookupKey, item.amount_cents)
    }
    if (invoice.currency !== item.currency) {
      return this.unfulfillable(invoice, 'currency_mismatch', lookupKey, item.amount_cents)
    }
    if (!subscriptionId) {
      return this.unfulfillable(invoice, 'missing_subscription', lookupKey, item.amount_cents)
    }
    if (!customerId) {
      return this.unfulfillable(invoice, 'missing_customer', lookupKey, item.amount_cents)
    }

    const metadataUserId = await this.subscriptionUserId(invoice, subscriptionId)
    const resolution = await resolveSubscriptionUser(this.userLookup, metadataUserId, customerId)
    if (resolution.userId === null) {
      return this.unfulfillable(invoice, resolution.reason, lookupKey, item.amount_cents, {
        metadataUserId: metadataUserId ?? null,
        ownerUserId: resolution.ownerUserId,
      })
    }

    return this.grant(invoice, item, resolution.userId)
  }

  /**
   * Logs a failed renewal payment. Grants nothing and never throws: the log is
   * best effort, and the subscription status reaches the stored row through
   * `customer.subscription.updated`.
   */
  async recordPaymentFailure(eventInvoice: Stripe.Invoice): Promise<void> {
    const subscriptionId = subscriptionIdOf(eventInvoice)
    const customerId = idOf(eventInvoice.customer)
    let userId: string | null = null
    try {
      if (subscriptionId && customerId) {
        const metadataUserId = await this.subscriptionUserId(eventInvoice, subscriptionId)
        const resolution = await resolveSubscriptionUser(this.userLookup, metadataUserId, customerId)
        userId = resolution.userId
      }
    } catch {
      userId = null
    }
    this.logger.warn('invoice.payment_failed', {
      invoiceId: eventInvoice.id ?? null,
      subscriptionId,
      customerId,
      userId,
      attemptCount: eventInvoice.attempt_count ?? null,
      billingReason: eventInvoice.billing_reason ?? null,
    })
  }

  /**
   * A paid subscription invoice that grants nothing (for example one a schedule
   * produced) is a warning so held-back credits stay visible; the rest is info.
   */
  private logIgnored(invoice: Stripe.Invoice): void {
    const subscriptionId = subscriptionIdOf(invoice)
    if (invoice.amount_paid > 0 && subscriptionId) {
      this.logger.warn('invoice.ignored_billing_reason', {
        invoiceId: invoice.id,
        subscriptionId,
        billingReason: invoice.billing_reason ?? null,
        amountPaid: invoice.amount_paid,
      })
      return
    }
    this.logger.info('invoice.ignored_billing_reason', {
      invoiceId: invoice.id,
      billingReason: invoice.billing_reason ?? null,
    })
  }

  private async grant(
    invoice: Stripe.Invoice,
    item: SubscriptionPlanItem,
    userId: string,
  ): Promise<InvoiceFulfillmentOutcome> {
    try {
      await this.creditService.grantCredits({
        userId,
        amount: item.amount_cents,
        creditsGranted: item.credits_per_period,
        stripeSourceId: invoice.id as string,
        sourceType: 'invoice',
      })
    } catch (error) {
      if (error instanceof CreditIdempotencyConflictError) {
        this.logger.info('invoice.idempotent_duplicate', { invoiceId: invoice.id, userId })
        return 'duplicate'
      }
      if (error instanceof CreditAccountNotFoundError) {
        return this.unfulfillable(invoice, 'user_not_found', item.lookup_key, item.amount_cents, { userId })
      }
      throw error
    }

    this.logger.info('invoice.credits_granted', {
      invoiceId: invoice.id,
      userId,
      lookupKey: item.lookup_key,
      creditsGranted: item.credits_per_period,
    })
    return 'granted'
  }

  /**
   * The subscription's `metadata.user_id`. Production retrieves the subscription;
   * with `trustEventPayload` the invoice's embedded `subscription_details.metadata` is used.
   */
  private async subscriptionUserId(invoice: Stripe.Invoice, subscriptionId: string): Promise<string | undefined> {
    const embedded = invoice.parent?.subscription_details?.metadata
    if (this.trustEventPayload && embedded) {
      return embedded.user_id
    }
    const subscription = await this.stripe.subscriptions.retrieve(subscriptionId)
    return subscription.metadata?.user_id
  }

  private async lookupKeyOf(priceId: string, embeddedPrice: unknown): Promise<string | null> {
    if (this.trustEventPayload && typeof embeddedPrice === 'object' && embeddedPrice !== null && 'lookup_key' in embeddedPrice) {
      return (embeddedPrice as { lookup_key: string | null }).lookup_key ?? null
    }
    const cached = this.lookupKeyCache.get(priceId)
    if (cached !== undefined) {
      return cached
    }
    const price = await this.stripe.prices.retrieve(priceId)
    const lookupKey = price.lookup_key ?? null
    this.lookupKeyCache.set(priceId, lookupKey)
    return lookupKey
  }

  private unfulfillable(
    invoice: Stripe.Invoice,
    reason: UnfulfillableReason,
    lookupKey: string | null = null,
    expectedAmount: number | null = null,
    extra: Record<string, unknown> = {},
  ): 'unfulfillable' {
    this.logger.error('invoice.unfulfillable', {
      reason,
      invoiceId: invoice.id,
      subscriptionId: subscriptionIdOf(invoice),
      customerId: idOf(invoice.customer),
      lookupKey,
      amountPaid: invoice.amount_paid,
      expectedAmount,
      currency: invoice.currency,
      billingReason: invoice.billing_reason ?? null,
      ...extra,
    })
    return 'unfulfillable'
  }
}

function subscriptionIdOf(invoice: Stripe.Invoice): string | null {
  return idOf(invoice.parent?.subscription_details?.subscription)
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  if (!value) {
    return null
  }
  return typeof value === 'string' ? value : value.id
}
