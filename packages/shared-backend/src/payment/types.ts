import type { AccountSession } from '../account/types'

export type { AccountSession }

export class PaymentUnauthorizedError extends Error {
  constructor(message = 'Authentication is required for this payment operation.') {
    super(message)
    this.name = 'PaymentUnauthorizedError'
  }
}

export class PaymentPackageNotFoundError extends Error {
  constructor(message = 'The requested credit package was not found.') {
    super(message)
    this.name = 'PaymentPackageNotFoundError'
  }
}

export class SubscriptionExistsError extends Error {
  constructor(message = 'The user already has a live subscription.') {
    super(message)
    this.name = 'SubscriptionExistsError'
  }
}

export class CatalogPriceMissingError extends Error {
  constructor(readonly lookupKey: string) {
    super(`No active Stripe price exists for catalog lookup key "${lookupKey}". Run the catalog sync script.`)
    this.name = 'CatalogPriceMissingError'
  }
}

export class StripeCustomerUserNotFoundError extends Error {
  constructor(readonly userId: string) {
    super(`No active user exists for id "${userId}", so no Stripe Customer can be linked.`)
    this.name = 'StripeCustomerUserNotFoundError'
  }
}

export class CheckoutSessionNotFoundError extends Error {
  constructor(message = 'The requested checkout session was not found.') {
    super(message)
    this.name = 'CheckoutSessionNotFoundError'
  }
}

export class CheckoutConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CheckoutConfigurationError'
  }
}

export class NoStripeCustomerError extends Error {
  constructor(message = 'The user has no Stripe customer yet.') {
    super(message)
    this.name = 'NoStripeCustomerError'
  }
}

export class PortalConfigurationMissingError extends Error {
  constructor(message = 'No Mako-managed Stripe portal configuration exists. Run the portal sync script.') {
    super(message)
    this.name = 'PortalConfigurationMissingError'
  }
}

export class PaymentValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaymentValidationError'
  }
}

export class PaymentWebhookSignatureError extends Error {
  constructor(message = 'Stripe webhook signature verification failed.') {
    super(message)
    this.name = 'PaymentWebhookSignatureError'
  }
}

export type PaymentServiceLogger = {
  info(event: string, context?: Record<string, unknown>): void
  warn(event: string, context?: Record<string, unknown>): void
  error(event: string, context?: Record<string, unknown>): void
}
