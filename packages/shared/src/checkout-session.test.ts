import { describe, expect, it } from 'vitest'
import {
  checkoutSessionStatusResponseSchema,
  createCheckoutSessionRequestSchema,
  createCheckoutSessionResponseSchema,
} from './checkout-session'

describe('checkout session schemas', function checkoutSessionSchemasSuite() {
  it('accepts a request with a lookup key and rejects an empty or missing one', function testRequest() {
    expect(createCheckoutSessionRequestSchema.parse({ lookup_key: 'mako_credits_10' })).toEqual({
      lookup_key: 'mako_credits_10',
    })
    expect(createCheckoutSessionRequestSchema.safeParse({ lookup_key: '' }).success).toBe(false)
    expect(createCheckoutSessionRequestSchema.safeParse({}).success).toBe(false)
  })

  it('requires a non-empty client secret in the create response', function testResponse() {
    expect(createCheckoutSessionResponseSchema.parse({ client_secret: 'cs_secret' })).toEqual({
      client_secret: 'cs_secret',
    })
    expect(createCheckoutSessionResponseSchema.safeParse({ client_secret: '' }).success).toBe(false)
  })

  it('limits the status response to the known status and payment_status values and strips extra fields', function testStatus() {
    expect(
      checkoutSessionStatusResponseSchema.parse({
        status: 'complete',
        payment_status: 'paid',
        fulfilled: true,
        mode: 'subscription',
        client_secret: 'x',
      }),
    ).toEqual({ status: 'complete', payment_status: 'paid', fulfilled: true, mode: 'subscription' })
    expect(
      checkoutSessionStatusResponseSchema.safeParse({ status: 'weird', payment_status: 'paid', fulfilled: false, mode: 'payment' }).success,
    ).toBe(false)
    expect(
      checkoutSessionStatusResponseSchema.safeParse({ status: 'open', payment_status: 'refunded', fulfilled: false, mode: 'payment' })
        .success,
    ).toBe(false)
  })

  it('requires a boolean fulfilled flag in the status response', function testFulfilled() {
    expect(checkoutSessionStatusResponseSchema.safeParse({ status: 'complete', payment_status: 'paid', mode: 'payment' }).success).toBe(
      false,
    )
    expect(
      checkoutSessionStatusResponseSchema.safeParse({ status: 'complete', payment_status: 'paid', fulfilled: 'yes', mode: 'payment' })
        .success,
    ).toBe(false)
  })

  it('requires mode to be payment or subscription', function testMode() {
    const base = { status: 'complete', payment_status: 'paid', fulfilled: false }
    expect(checkoutSessionStatusResponseSchema.safeParse(base).success).toBe(false)
    expect(checkoutSessionStatusResponseSchema.safeParse({ ...base, mode: 'setup' }).success).toBe(false)
    expect(checkoutSessionStatusResponseSchema.safeParse({ ...base, mode: 'payment' }).success).toBe(true)
    expect(checkoutSessionStatusResponseSchema.safeParse({ ...base, mode: 'subscription' }).success).toBe(true)
  })
})
