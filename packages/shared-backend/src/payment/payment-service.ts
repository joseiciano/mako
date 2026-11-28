import type { CreditPackage } from '@mako/shared'
import type { Stripe } from 'stripe'
import { CreditIdempotencyConflictError } from '../credit/types'
import type { CreditService } from '../credit/credit-service'
import {
  PaymentWebhookSignatureError,
  type PaymentServiceLogger,
} from './types'
import { resolveLegacyPackageId } from './catalog'
import { CheckoutFulfillment } from './checkout-fulfillment'
import type { InvoiceFulfillment } from './invoice-fulfillment'
import { isSubscriptionSyncEvent, type SubscriptionSync } from './subscription-sync'

export type PaymentServiceOptions = {
  /** Local only: fulfill from the event's embedded line items instead of retrieving the session. */
  trustEventLineItems?: boolean
  /** Keeps stripe_subscriptions in step with Stripe; subscription events are acknowledged without it. */
  subscriptionSync?: Pick<SubscriptionSync, 'syncFromEvent' | 'syncSubscription'>
  /** Grants plan credits from paid subscription invoices; invoice events are acknowledged without it. */
  invoiceFulfillment?: Pick<InvoiceFulfillment, 'fulfill' | 'recordPaymentFailure'>
}

export class PaymentService {
  private readonly fulfillment: CheckoutFulfillment
  private readonly subscriptionSync: Pick<SubscriptionSync, 'syncFromEvent' | 'syncSubscription'> | null
  private readonly invoiceFulfillment: Pick<InvoiceFulfillment, 'fulfill' | 'recordPaymentFailure'> | null

  constructor(
    private readonly stripe: Stripe,
    private readonly creditService: CreditService,
    private readonly packages: readonly CreditPackage[],
    private readonly logger: PaymentServiceLogger,
    options: PaymentServiceOptions = {},
  ) {
    this.fulfillment = new CheckoutFulfillment(stripe, creditService, logger, options.trustEventLineItems ?? false)
    this.subscriptionSync = options.subscriptionSync ?? null
    this.invoiceFulfillment = options.invoiceFulfillment ?? null
  }

  listPackages(): CreditPackage[] {
    return this.packages.map(function clone(pkg) { return { ...pkg } })
  }

  async handleWebhook(
    rawBody: string,
    signature: string,
    webhookSecret: string,
  ): Promise<void> {
    let event: Stripe.Event
    try {
      event = await this.stripe.webhooks.constructEventAsync(
        rawBody,
        signature,
        webhookSecret,
      )
    } catch (error) {
      throw new PaymentWebhookSignatureError(
        error instanceof Error ? error.message : 'Unknown signature verification error.',
      )
    }

    if (
      event.type === 'checkout.session.completed' ||
      event.type === 'checkout.session.async_payment_succeeded' ||
      event.type === 'checkout.session.async_payment_failed'
    ) {
      await this.handleCheckoutSessionEvent(event)
      return
    }

    if (event.type === 'payment_intent.succeeded') {
      await this.handlePaymentIntentSucceeded(event)
      return
    }

    if (event.type === 'payment_intent.payment_failed') {
      this.handlePaymentIntentFailed(event)
      return
    }

    if (event.type === 'invoice.paid') {
      await this.invoiceFulfillment?.fulfill(event.data.object)
      return
    }

    if (event.type === 'invoice.payment_failed') {
      await this.invoiceFulfillment?.recordPaymentFailure(event.data.object)
      return
    }

    if (isSubscriptionSyncEvent(event)) {
      await this.subscriptionSync?.syncFromEvent(event)
      return
    }

    // Acknowledge all other recognized event types without action.
  }

  private async handleCheckoutSessionEvent(
    event: Stripe.CheckoutSessionCompletedEvent | Stripe.CheckoutSessionAsyncPaymentSucceededEvent | Stripe.CheckoutSessionAsyncPaymentFailedEvent,
  ): Promise<void> {
    const session = event.data.object
    if (session.mode === 'subscription') {
      await this.handleSubscriptionCheckout(event.type, session)
      return
    }
    if (session.mode !== 'payment') {
      return
    }

    if (event.type === 'checkout.session.async_payment_failed') {
      this.logger.error('checkout.session.async_payment_failed', {
        sessionId: session.id,
        userId: session.client_reference_id ?? session.metadata?.user_id ?? null,
      })
      return
    }

    if (event.type === 'checkout.session.completed' && session.payment_status !== 'paid') {
      this.logger.info('checkout.session.awaiting_async_payment', { sessionId: session.id })
      return
    }

    await this.fulfillment.fulfill(session)
  }

  /**
   * Subscription-mode sessions never grant: the first paid invoice does. The
   * completed event only refreshes stored subscription state so /billing
   * updates before the subscription events arrive.
   */
  private async handleSubscriptionCheckout(eventType: string, session: Stripe.Checkout.Session): Promise<void> {
    if (eventType !== 'checkout.session.completed') {
      return
    }
    const subscriptionId = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id
    if (!subscriptionId) {
      this.logger.info('checkout.session.subscription_missing', { sessionId: session.id })
      return
    }
    await this.subscriptionSync?.syncSubscription(subscriptionId)
  }

  private async handlePaymentIntentSucceeded(event: Stripe.Event): Promise<void> {
    const paymentIntent = event.data.object as Stripe.PaymentIntent

    if (!paymentIntent.metadata.package_id && (paymentIntent.metadata.lookup_key || paymentIntent.metadata.kind)) {
      this.logger.info('payment_intent.succeeded.checkout_managed', { stripePaymentIntentId: paymentIntent.id })
      return
    }

    const packageId = paymentIntent.metadata.package_id
    const userId = paymentIntent.metadata.user_id
    const stripePaymentIntentId = paymentIntent.id

    if (!packageId || !userId) {
      this.logger.error('payment_intent.succeeded.missing_metadata', { stripePaymentIntentId })
      return
    }

    const lookupKey = resolveLegacyPackageId(packageId) ?? packageId
    const pkg = this.packages.find(function matchId(p) { return p.package_id === lookupKey })

    if (!pkg) {
      this.logger.error('payment_intent.succeeded.unknown_package', { stripePaymentIntentId, packageId })
      return
    }

    try {
      await this.creditService.grantCredits({
        userId,
        amount: paymentIntent.amount_received,
        creditsGranted: pkg.credits_granted,
        stripeSourceId: stripePaymentIntentId,
        sourceType: 'payment_intent',
        stripePaymentIntentId,
      })
      this.logger.info('payment_intent.succeeded.credits_granted', { stripePaymentIntentId, userId, creditsGranted: pkg.credits_granted })
    } catch (error) {
      if (error instanceof CreditIdempotencyConflictError) {
        this.logger.info('payment_intent.succeeded.idempotent_duplicate', { stripePaymentIntentId })
        return
      }
      throw error
    }
  }

  private handlePaymentIntentFailed(event: Stripe.Event): void {
    const paymentIntent = event.data.object as Stripe.PaymentIntent
    this.logger.error('payment_intent.payment_failed', {
      stripePaymentIntentId: paymentIntent.id,
      userId: paymentIntent.metadata.user_id,
    })
  }
}
