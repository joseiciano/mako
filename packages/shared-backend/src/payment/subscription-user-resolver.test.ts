import { describe, expect, it, vi } from 'vitest'
import { resolveSubscriptionUser } from './subscription-user-resolver'

function lookup(owner: string | null) {
  return { findUserIdByStripeCustomerId: vi.fn().mockResolvedValue(owner) }
}

describe('resolveSubscriptionUser', function resolverSuite() {
  it('returns the user when the metadata user owns the customer', async function testMatch() {
    expect(await resolveSubscriptionUser(lookup('user-1'), 'user-1', 'cus_1')).toEqual({ userId: 'user-1' })
  })

  it('reports a mismatch when the metadata user is not the customer owner', async function testMismatch() {
    expect(await resolveSubscriptionUser(lookup('user-2'), 'user-1', 'cus_1')).toEqual({
      userId: null,
      reason: 'user_mismatch',
      ownerUserId: 'user-2',
    })
  })

  it('reports an unknown customer when no live user owns it', async function testUnknownCustomer() {
    expect(await resolveSubscriptionUser(lookup(null), 'user-1', 'cus_1')).toEqual({
      userId: null,
      reason: 'customer_unknown',
      ownerUserId: null,
    })
  })

  it('reports missing metadata without trusting the customer owner alone', async function testMissingMetadata() {
    expect(await resolveSubscriptionUser(lookup('user-1'), undefined, 'cus_1')).toEqual({
      userId: null,
      reason: 'missing_metadata',
      ownerUserId: 'user-1',
    })
    expect(await resolveSubscriptionUser(lookup('user-1'), '', 'cus_1')).toMatchObject({ reason: 'missing_metadata' })
  })
})
