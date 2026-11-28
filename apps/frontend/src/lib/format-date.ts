/**
 * Formats an ISO timestamp as a short date in UTC so the date never shifts
 * across timezones. Returns a dash for a value that is not a date.
 */
export function formatDateUtc(value: string): string {
  const parsed = new Date(value)

  if (Number.isNaN(parsed.valueOf())) {
    return '—'
  }

  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
