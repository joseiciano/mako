import { describe, expect, it } from 'vitest'
import { validateBillingSearch } from './billing-search'

describe('validateBillingSearch', function billingSearchSuite() {
  it('keeps a Checkout Session id', function run() {
    expect(validateBillingSearch({ session_id: 'cs_test_a1B2c3' })).toEqual({
      session_id: 'cs_test_a1B2c3',
    })
  })

  it('drops values that are not Checkout Session ids', function run() {
    expect(validateBillingSearch({ session_id: 'pi_123' })).toEqual({})
    expect(validateBillingSearch({ session_id: 'cs_../admin' })).toEqual({})
    expect(validateBillingSearch({ session_id: ['cs_a', 'cs_b'] })).toEqual({})
    expect(validateBillingSearch({ session_id: 42 })).toEqual({})
    expect(validateBillingSearch({ session_id: `cs_${'a'.repeat(300)}` })).toEqual({})
  })

  it('returns no session_id when the parameter is absent', function run() {
    expect(validateBillingSearch({})).toEqual({})
  })
})
