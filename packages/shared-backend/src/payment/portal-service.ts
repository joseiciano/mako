import type { CreatePortalSessionResponse } from '@mako/shared'
import type { Stripe } from 'stripe'
import type { StripeCustomerRepository } from './stripe-customer-repository'
import {
  CheckoutConfigurationError,
  NoStripeCustomerError,
  PortalConfigurationMissingError,
  type PaymentServiceLogger,
} from './types'

const PORTAL_CONFIGURATION_PAGE_SIZE = 100

export type PortalConfigurationResolver = {
  resolveConfigurationId(): Promise<string>
}

type PortalConfigurationCache = { id: string | null }

type PortalConfigurationResolverOptions = {
  stripe: Stripe
  logger: PaymentServiceLogger
  cache?: PortalConfigurationCache
}

// Module scope lives as long as the Worker isolate; only a hit is stored, so a miss is looked up again.
const isolatePortalConfigurationCache: PortalConfigurationCache = { id: null }

/**
 * Finds the one active portal configuration marked metadata.mako_managed = 'true'
 * (the list API cannot filter by metadata). The default configuration cannot be
 * relied on because is_default is read-only in the API.
 */
export function createPortalConfigurationResolver(
  options: PortalConfigurationResolverOptions,
): PortalConfigurationResolver {
  const cache = options.cache ?? isolatePortalConfigurationCache

  return {
    async resolveConfigurationId() {
      if (cache.id) {
        return cache.id
      }

      let startingAfter: string | undefined
      for (;;) {
        const page = await options.stripe.billingPortal.configurations.list({
          active: true,
          limit: PORTAL_CONFIGURATION_PAGE_SIZE,
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        })
        const found = page.data.find((configuration) => configuration.metadata?.mako_managed === 'true')
        if (found) {
          cache.id = found.id
          return found.id
        }
        const last = page.data[page.data.length - 1]
        if (!page.has_more || !last) {
          break
        }
        startingAfter = last.id
      }

      options.logger.error('portal.configuration_missing', {
        action: 'Run the portal configuration sync script (sync-portal-configuration).',
      })
      throw new PortalConfigurationMissingError()
    },
  }
}

export type PortalCustomerLookup = Pick<StripeCustomerRepository, 'getUser'>

export class PortalService {
  constructor(
    private readonly stripe: Stripe,
    private readonly customers: PortalCustomerLookup,
    private readonly configurations: PortalConfigurationResolver,
    private readonly logger: PaymentServiceLogger,
    private readonly frontendOrigin: string | undefined,
  ) {}

  async createPortalSession(userId: string): Promise<CreatePortalSessionResponse> {
    try {
      return await this.createSession(userId)
    } catch (error) {
      if (!(error instanceof NoStripeCustomerError || error instanceof PortalConfigurationMissingError)) {
        this.logger.error('portal_session.create_failed', {
          userId,
          error: error instanceof Error ? error.message : String(error),
        })
      }
      throw error
    }
  }

  private async createSession(userId: string): Promise<CreatePortalSessionResponse> {
    const user = await this.customers.getUser(userId)
    if (!user?.stripeCustomerId) {
      throw new NoStripeCustomerError()
    }
    const returnUrl = this.buildReturnUrl()
    const configuration = await this.configurations.resolveConfigurationId()

    const session = await this.stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      configuration,
      return_url: returnUrl,
    })
    this.logger.info('portal_session.created', { userId })
    return { url: session.url }
  }

  private buildReturnUrl(): string {
    const origin = this.frontendOrigin?.trim()
    if (!origin) {
      throw new CheckoutConfigurationError('FRONTEND_ORIGIN is not configured; cannot build the portal return URL.')
    }
    return `${origin.replace(/\/+$/, '')}/billing`
  }
}
