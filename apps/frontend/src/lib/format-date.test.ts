import { describe, expect, it } from 'vitest'
import { formatDateUtc } from './format-date'

describe('formatDateUtc', function formatDateUtcSuite() {
  it('formats an ISO timestamp as a short UTC date', function run() {
    expect(formatDateUtc('2026-12-01T00:00:00.000Z')).toBe('Dec 1, 2026')
  })

  it('does not shift the date for late-evening UTC timestamps', function run() {
    expect(formatDateUtc('2026-12-31T23:59:59.000Z')).toBe('Dec 31, 2026')
  })

  it('returns a dash for an unparseable value', function run() {
    expect(formatDateUtc('not-a-date')).toBe('—')
  })
})
