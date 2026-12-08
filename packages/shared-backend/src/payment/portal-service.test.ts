import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import { createPortalConfigurationResolver, PortalService } from './portal-service'
import { CheckoutConfigurationError, NoStripeCustomerError, PortalConfigurationMissingError } from './types'

const origin = 'https://app.example.com'

function config(id: string, managed?: string) {
  return { id, metadata: managed === undefined ? {} : { mako_managed: managed } }
}

function setupResolver(pages: Array<{ data: unknown[]; has_more: boolean }>) {
  const list = vi.fn()
  for (const page of pages) {
    list.mockResolvedValueOnce(page)
  }
  const stripe = { billingPortal: { configurations: { list } } } as unknown as Stripe
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const cache = { id: null as string | null }
  const resolver = createPortalConfigurationResolver({ stripe, logger, cache })
  return { resolver, list, logger, cache }
}

describe('createPortalConfigurationResolver', function resolverSuite() {
  it('returns the id of the Mako-managed active configuration', async function testFound() {
    const { resolver, list } = setupResolver([
      { data: [config('bpc_other'), config('bpc_unmanaged', 'false'), config('bpc_mako', 'true')], has_more: false },
    ])

    await expect(resolver.resolveConfigurationId()).resolves.toBe('bpc_mako')
    expect(list).toHaveBeenCalledWith({ active: true, limit: 100 })
  })

  it('pages through the list until it finds the managed configuration', async function testPaging() {
    const { resolver, list } = setupResolver([
      { data: [config('bpc_1'), config('bpc_2')], has_more: true },
      { data: [config('bpc_3', 'true')], has_more: false },
    ])

    await expect(resolver.resolveConfigurationId()).resolves.toBe('bpc_3')
    expect(list).toHaveBeenNthCalledWith(2, { active: true, limit: 100, starting_after: 'bpc_2' })
  })

  it('caches the id after the first lookup', async function testCache() {
    const { resolver, list } = setupResolver([{ data: [config('bpc_mako', 'true')], has_more: false }])

    await resolver.resolveConfigurationId()
    await resolver.resolveConfigurationId()

    expect(list).toHaveBeenCalledTimes(1)
  })

  it('logs portal.configuration_missing, throws, and does not cache a miss', async function testMiss() {
    const { resolver, list, logger } = setupResolver([
      { data: [config('bpc_1')], has_more: false },
      { data: [config('bpc_mako', 'true')], has_more: false },
    ])

    await expect(resolver.resolveConfigurationId()).rejects.toBeInstanceOf(PortalConfigurationMissingError)
    expect(logger.error).toHaveBeenCalledWith('portal.configuration_missing', expect.any(Object))
    await expect(resolver.resolveConfigurationId()).resolves.toBe('bpc_mako')
    expect(list).toHaveBeenCalledTimes(2)
  })
})

function setupService(
  options: { origin?: string | undefined; stripeCustomerId?: string | null; user?: boolean } = {},
) {
  const create = vi.fn().mockResolvedValue({ url: 'https://billing.stripe.com/p/session/abc' })
  const stripe = { billingPortal: { sessions: { create } } } as unknown as Stripe
  const stripeCustomerId = 'stripeCustomerId' in options ? options.stripeCustomerId : 'cus_1'
  const getUser = vi.fn().mockImplementation(async (userId: string) =>
    options.user === false ? null : { id: userId, email: 'a@b.c', name: 'A', stripeCustomerId },
  )
  const resolveConfigurationId = vi.fn().mockResolvedValue('bpc_mako')
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const frontendOrigin = 'origin' in options ? options.origin : origin
  const service = new PortalService(stripe, { getUser }, { resolveConfigurationId }, logger, frontendOrigin)
  return { service, create, getUser, resolveConfigurationId, logger }
}

describe('PortalService.createPortalSession', function serviceSuite() {
  it('creates a session for the stored customer with the managed configuration and billing return URL', async function testSuccess() {
    const { service, create, getUser } = setupService({ origin: `${origin}/` })

    await expect(service.createPortalSession('user-1')).resolves.toEqual({
      url: 'https://billing.stripe.com/p/session/abc',
    })
    expect(getUser).toHaveBeenCalledWith('user-1')
    expect(create).toHaveBeenCalledWith({
      customer: 'cus_1',
      configuration: 'bpc_mako',
      return_url: `${origin}/billing`,
    })
  })

  it('throws NoStripeCustomerError and makes no Stripe call when the user has no stored customer', async function testNoCustomer() {
    const { service, create, resolveConfigurationId } = setupService({ stripeCustomerId: null })

    await expect(service.createPortalSession('user-1')).rejects.toBeInstanceOf(NoStripeCustomerError)
    expect(resolveConfigurationId).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
  })

  it('throws NoStripeCustomerError when the user does not exist', async function testNoUser() {
    const { service, create } = setupService({ user: false })

    await expect(service.createPortalSession('user-1')).rejects.toBeInstanceOf(NoStripeCustomerError)
    expect(create).not.toHaveBeenCalled()
  })

  it('throws CheckoutConfigurationError when FRONTEND_ORIGIN is unset', async function testNoOrigin() {
    const { service, create } = setupService({ origin: undefined })

    await expect(service.createPortalSession('user-1')).rejects.toBeInstanceOf(CheckoutConfigurationError)
    expect(create).not.toHaveBeenCalled()
  })

  it('propagates a missing configuration and creates no session', async function testMissingConfig() {
    const { service, create, resolveConfigurationId } = setupService()
    resolveConfigurationId.mockRejectedValue(new PortalConfigurationMissingError())

    await expect(service.createPortalSession('user-1')).rejects.toBeInstanceOf(PortalConfigurationMissingError)
    expect(create).not.toHaveBeenCalled()
  })
})
