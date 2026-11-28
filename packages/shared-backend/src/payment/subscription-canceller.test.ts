import { describe, expect, it, vi } from 'vitest'
import { StripeSubscriptionCanceller } from './subscription-canceller'
import type { SubscriptionRecord } from './subscription-repository'

const record: SubscriptionRecord = {
  id: 'sub_1',
  userId: 'user-1',
  stripeCustomerId: 'cus_1',
  lookupKey: 'mako_plan_intensive_monthly',
  status: 'active',
  currentPeriodEnd: new Date('2026-12-28T00:00:00.000Z'),
  cancelAtPeriodEnd: false,
  scheduledLookupKey: null,
}

function setup(cancel = vi.fn().mockResolvedValue({ id: 'sub_1', status: 'canceled' })) {
  const findLiveByUser = vi.fn().mockResolvedValue(record)
  const canceller = new StripeSubscriptionCanceller(
    { subscriptions: { cancel } } as never,
    { findLiveByUser },
  )
  return { canceller, cancel, findLiveByUser }
}

describe('StripeSubscriptionCanceller', function cancellerSuite() {
  it('lists the live subscription id from the repository', async function testList() {
    const { canceller, findLiveByUser } = setup()

    expect(await canceller.listLiveSubscriptionIds('user-1')).toEqual(['sub_1'])
    expect(findLiveByUser).toHaveBeenCalledWith('user-1')
  })

  it('lists nothing when the user has no live subscription', async function testNone() {
    const { canceller, findLiveByUser } = setup()
    findLiveByUser.mockResolvedValue(null)

    expect(await canceller.listLiveSubscriptionIds('user-1')).toEqual([])
  })

  it('cancels immediately with no proration and no final invoice, under an idempotency key', async function testCancel() {
    const { canceller, cancel } = setup()

    await canceller.cancelSubscription('sub_1')

    expect(cancel).toHaveBeenCalledWith(
      'sub_1',
      { prorate: false, invoice_now: false },
      { idempotencyKey: expect.stringMatching(/^account-delete-cancel:sub_1:/) },
    )
  })

  it('treats resource_missing as already cancelled', async function testMissing() {
    const { canceller } = setup(vi.fn().mockRejectedValue({ code: 'resource_missing' }))

    await expect(canceller.cancelSubscription('sub_1')).resolves.toBeUndefined()
  })

  it('rethrows any other Stripe failure', async function testFailure() {
    const failure = Object.assign(new Error('rate limited'), { code: 'rate_limit' })
    const { canceller } = setup(vi.fn().mockRejectedValue(failure))

    await expect(canceller.cancelSubscription('sub_1')).rejects.toBe(failure)
  })
})
