const PLAN_KEY_PATTERN = /^mako_plan_([a-z0-9]+)_monthly$/

/**
 * The subscription state carries only the scheduled plan's lookup key, so the
 * name is read from the key. An unrecognised key gets a neutral label.
 */
export function formatPlanLabel(lookupKey: string): string {
  const match = PLAN_KEY_PATTERN.exec(lookupKey)

  if (!match) {
    return 'another plan'
  }

  return match[1].charAt(0).toUpperCase() + match[1].slice(1)
}

export function formatSubscriptionStatus(status: string): string {
  const words = status.replaceAll('_', ' ').trim()

  if (words.length === 0) {
    return 'Unknown'
  }

  return words.charAt(0).toUpperCase() + words.slice(1)
}
