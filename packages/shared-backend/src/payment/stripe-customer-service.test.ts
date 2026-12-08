import { describe, expect, it, vi } from 'vitest'
import type { Stripe } from 'stripe'
import type { StripeCustomerRepository, StripeCustomerUser } from './stripe-customer-repository'
import { StripeCustomerService } from './stripe-customer-service'
import { StripeCustomerUserNotFoundError } from './types'

const userId = 'user-1'

function createFakeRepository(initial: StripeCustomerUser | null) {
  let user = initial ? { ...initial } : null
  const setIfUnset = vi.fn(async function setIfUnset(id: string, customerId: string) {
    if (!user || user.id !== id || user.stripeCustomerId !== null) {
      return false
    }
    user.stripeCustomerId = customerId
    return true
  })
  const repository = {
    getUser: vi.fn(async function getUser() {
      return user ? { ...user } : null
    }),
    setIfUnset,
  } as unknown as StripeCustomerRepository
  return { repository, setIfUnset, current: () => user }
}

function createSetup(initial: StripeCustomerUser | null, createImpl?: () => Promise<{ id: string }>) {
  const create = vi.fn(createImpl ?? (async () => ({ id: 'cus_new' })))
  const stripe = { customers: { create } } as unknown as Stripe
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const fake = createFakeRepository(initial)
  const service = new StripeCustomerService(stripe, fake.repository, logger)
  return { service, create, logger, ...fake }
}

const unlinkedUser: StripeCustomerUser = { id: userId, email: 'a@b.com', name: 'Ada', stripeCustomerId: null }

describe('StripeCustomerService', function stripeCustomerServiceSuite() {
  it('reuses the stored customer id without calling Stripe', async function testReuse() {
    const { service, create, setIfUnset } = createSetup({ ...unlinkedUser, stripeCustomerId: 'cus_existing' })

    await expect(service.getOrCreateStripeCustomer(userId)).resolves.toBe('cus_existing')
    expect(create).not.toHaveBeenCalled()
    expect(setIfUnset).not.toHaveBeenCalled()
  })

  it('creates one customer with email, name, metadata and an idempotency key, then stores it', async function testCreate() {
    const { service, create, current } = createSetup(unlinkedUser)

    await expect(service.getOrCreateStripeCustomer(userId)).resolves.toBe('cus_new')
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith(
      { email: 'a@b.com', name: 'Ada', metadata: { user_id: userId } },
      { idempotencyKey: `customer-create:${userId}` },
    )
    expect(current()?.stripeCustomerId).toBe('cus_new')
  })

  it('creates the customer once for two sequential calls', async function testTwiceSequential() {
    const { service, create } = createSetup(unlinkedUser)

    const first = await service.getOrCreateStripeCustomer(userId)
    const second = await service.getOrCreateStripeCustomer(userId)

    expect(first).toBe(second)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('returns the stored id of a concurrent writer that stored first', async function testConcurrent() {
    const { service, create, current } = createSetup(unlinkedUser)

    const results = await Promise.all([
      service.getOrCreateStripeCustomer(userId),
      service.getOrCreateStripeCustomer(userId),
    ])

    expect(results[0]).toBe(results[1])
    expect(results[0]).toBe(current()?.stripeCustomerId)
  })

  it('returns the winner id when the conditional store finds the column already set', async function testLostRace() {
    const { service, repository, setIfUnset } = createSetup(unlinkedUser)
    const getUser = vi.mocked(repository.getUser)
    getUser.mockResolvedValueOnce(unlinkedUser)
    getUser.mockResolvedValueOnce({ ...unlinkedUser, stripeCustomerId: 'cus_winner' })
    setIfUnset.mockResolvedValueOnce(false)

    await expect(service.getOrCreateStripeCustomer(userId)).resolves.toBe('cus_winner')
  })

  it('throws for an unknown or deleted user without calling Stripe', async function testUnknownUser() {
    const { service, create } = createSetup(null)

    await expect(service.getOrCreateStripeCustomer(userId)).rejects.toBeInstanceOf(StripeCustomerUserNotFoundError)
    expect(create).not.toHaveBeenCalled()
  })

  it('throws when the user disappears before the winner can be re-read', async function testDeletedMidFlight() {
    const { service, repository, setIfUnset } = createSetup(unlinkedUser)
    const getUser = vi.mocked(repository.getUser)
    getUser.mockResolvedValueOnce(unlinkedUser)
    getUser.mockResolvedValueOnce(null)
    setIfUnset.mockResolvedValueOnce(false)

    await expect(service.getOrCreateStripeCustomer(userId)).rejects.toBeInstanceOf(StripeCustomerUserNotFoundError)
  })

  it('surfaces a Stripe error, logs the user id without the email, and stores nothing', async function testStripeError() {
    const failure = new Error('stripe down')
    const { service, logger, current } = createSetup(unlinkedUser, async () => {
      throw failure
    })

    await expect(service.getOrCreateStripeCustomer(userId)).rejects.toBe(failure)
    expect(current()?.stripeCustomerId).toBeNull()
    expect(logger.error).toHaveBeenCalledWith('stripe_customer.create_failed', expect.objectContaining({ userId }))
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain('a@b.com')
  })

  it('logs and rethrows a database failure while storing the id', async function testDbError() {
    const failure = new Error('db down')
    const { service, setIfUnset, logger } = createSetup(unlinkedUser)
    setIfUnset.mockRejectedValueOnce(failure)

    await expect(service.getOrCreateStripeCustomer(userId)).rejects.toBe(failure)
    expect(logger.error).toHaveBeenCalledWith('stripe_customer.create_failed', expect.objectContaining({ userId }))
  })
})
