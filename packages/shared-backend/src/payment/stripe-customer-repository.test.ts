import { describe, expect, it } from 'vitest'
import type { SqlQuery } from '../index'
import { StripeCustomerRepository } from './stripe-customer-repository'

function createExecutor(rows: unknown[]) {
  const queries: SqlQuery[] = []
  const executor = {
    async query<Row>(query: SqlQuery) {
      queries.push(query)
      return { rows: rows as Row[] }
    },
  }
  return { executor, queries }
}

describe('StripeCustomerRepository', function stripeCustomerRepositorySuite() {
  it('reads the user identity and stored customer id for a live user', async function testGetUser() {
    const { executor, queries } = createExecutor([
      { id: 'user-1', email: 'a@b.com', name: 'Ada', stripe_customer_id: 'cus_1' },
    ])

    const user = await new StripeCustomerRepository(executor).getUser('user-1')

    expect(user).toEqual({ id: 'user-1', email: 'a@b.com', name: 'Ada', stripeCustomerId: 'cus_1' })
    expect(queries[0]?.text).toContain('deleted_at IS NULL')
    expect(queries[0]?.values).toEqual(['user-1'])
  })

  it('returns null when no live user matches', async function testMissingUser() {
    const { executor } = createExecutor([])

    await expect(new StripeCustomerRepository(executor).getUser('user-1')).resolves.toBeNull()
  })

  it('stores the customer id only where the column is still null', async function testConditionalUpdate() {
    const { executor, queries } = createExecutor([{ stripe_customer_id: 'cus_1' }])

    const stored = await new StripeCustomerRepository(executor).setIfUnset('user-1', 'cus_1')

    expect(stored).toBe(true)
    expect(queries[0]?.text).toContain('stripe_customer_id IS NULL')
    expect(queries[0]?.text).toContain('RETURNING')
    expect(queries[0]?.values).toEqual(['user-1', 'cus_1'])
  })

  it('reports false when another writer already stored an id', async function testLostRace() {
    const { executor } = createExecutor([])

    await expect(new StripeCustomerRepository(executor).setIfUnset('user-1', 'cus_2')).resolves.toBe(false)
  })
  it('finds the live user who owns a Stripe customer id', async function testFindByCustomer() {
    const { executor, queries } = createExecutor([{ id: 'user-1' }])

    const userId = await new StripeCustomerRepository(executor).findUserIdByStripeCustomerId('cus_1')

    expect(userId).toBe('user-1')
    expect(queries[0]?.text).toContain('stripe_customer_id = $1')
    expect(queries[0]?.text).toContain('deleted_at IS NULL')
    expect(queries[0]?.values).toEqual(['cus_1'])
  })

  it('returns null when no live user owns the customer id', async function testFindByCustomerMissing() {
    const { executor } = createExecutor([])

    expect(await new StripeCustomerRepository(executor).findUserIdByStripeCustomerId('cus_x')).toBeNull()
  })
})
