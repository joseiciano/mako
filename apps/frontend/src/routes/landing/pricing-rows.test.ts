import { describe, expect, it } from 'vitest'
import { CATALOG } from '@mako/shared'
import { buildPricingRows } from './pricing-rows'

describe('buildPricingRows', function () {
  it('maps every catalog pack with price and per-session cost', function () {
    const packs = CATALOG.filter(function isPack(item) {
      return item.kind === 'credit_pack'
    })
    const rows = buildPricingRows(CATALOG).packs

    expect(rows.map((row) => row.id)).toEqual(packs.map((p) => p.lookup_key))
    expect(rows.map((row) => [row.title, row.price, row.detail])).toEqual([
      ['5 credits', '$25', '$5.00 per session'],
      ['10 credits', '$45', '$4.50 per session'],
      ['20 credits', '$80', '$4.00 per session'],
    ])
  })

  it('maps every catalog plan with price, credits and per-session cost', function () {
    const rows = buildPricingRows(CATALOG).plans

    expect(rows.map((row) => row.id)).toEqual([
      'mako_plan_practice_monthly',
      'mako_plan_intensive_monthly',
    ])
    expect(
      rows.map((row) => [row.name, row.price, row.period, row.detail]),
    ).toEqual([
      ['Practice', '$15', '/ month', '4 credits every month · $3.75 per session'],
      ['Intensive', '$36', '/ month', '12 credits every month · $3.00 per session'],
    ])
  })

  it('keeps non-whole prices with cents', function () {
    const { packs } = buildPricingRows([
      {
        lookup_key: 'x',
        kind: 'credit_pack',
        display_name: 'x',
        amount_cents: 1250,
        currency: 'usd',
        credits_granted: 5,
        tax_code: 't',
      },
    ])

    expect(packs[0].price).toBe('$12.50')
    expect(packs[0].detail).toBe('$2.50 per session')
  })
})
