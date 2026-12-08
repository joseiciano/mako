import type { Stripe } from 'stripe'
import type { StripeCustomerRepository } from './stripe-customer-repository'
import { StripeCustomerUserNotFoundError, type PaymentServiceLogger } from './types'

export class StripeCustomerService {
  constructor(
    private readonly stripe: Stripe,
    private readonly repository: StripeCustomerRepository,
    private readonly logger: PaymentServiceLogger,
  ) {}

  /**
   * Returns the user's Stripe Customer id, creating the Customer on first use.
   * The idempotency key makes a retry after a failed store reuse the same
   * Customer; the conditional store makes concurrent callers converge on one id.
   */
  async getOrCreateStripeCustomer(userId: string): Promise<string> {
    try {
      return await this.resolveCustomerId(userId)
    } catch (error) {
      if (!(error instanceof StripeCustomerUserNotFoundError)) {
        this.logger.error('stripe_customer.create_failed', {
          userId,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      throw error
    }
  }

  private async resolveCustomerId(userId: string): Promise<string> {
    const user = await this.repository.getUser(userId)
    if (!user) {
      throw new StripeCustomerUserNotFoundError(userId)
    }
    if (user.stripeCustomerId) {
      return user.stripeCustomerId
    }

    const customer = await this.stripe.customers.create(
      { email: user.email, name: user.name, metadata: { user_id: user.id } },
      { idempotencyKey: `customer-create:${user.id}` },
    )
    if (await this.repository.setIfUnset(user.id, customer.id)) {
      return customer.id
    }

    const winner = await this.repository.getUser(userId)
    if (!winner?.stripeCustomerId) {
      throw new StripeCustomerUserNotFoundError(userId)
    }
    return winner.stripeCustomerId
  }
}
