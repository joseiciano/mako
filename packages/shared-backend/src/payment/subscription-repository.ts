import type { SqlQueryExecutor } from '../index'

export type SubscriptionStatus =
  | 'incomplete'
  | 'incomplete_expired'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'paused'

export type SubscriptionRecord = {
  id: string
  userId: string
  stripeCustomerId: string
  lookupKey: string
  status: SubscriptionStatus
  currentPeriodEnd: Date
  cancelAtPeriodEnd: boolean
  scheduledLookupKey: string | null
}

type SubscriptionRow = {
  id: string
  user_id: string
  stripe_customer_id: string
  lookup_key: string
  status: SubscriptionStatus
  current_period_end: string | Date
  cancel_at_period_end: boolean
  scheduled_lookup_key: string | null
}

const LIVE_INDEX_NAME = 'idx_stripe_subscriptions_live_user'

/** True for the unique violation raised by the one-live-subscription-per-user index. */
export function isLiveSubscriptionConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== '23505') {
    return false
  }
  const constraint = 'constraint' in error ? error.constraint : undefined
  return constraint === undefined || constraint === null || constraint === LIVE_INDEX_NAME
}

export class SubscriptionRepository {
  constructor(
    private readonly executor: SqlQueryExecutor,
    private readonly now: () => Date = function currentTime() { return new Date() },
  ) {}

  /** Insert or refresh a subscription by Stripe id. `created_at` is kept on conflict; `user_id` never changes. */
  async upsert(record: SubscriptionRecord): Promise<void> {
    const timestamp = this.now().toISOString()
    await this.executor.query({
      text: `
        INSERT INTO stripe_subscriptions (
          id, user_id, stripe_customer_id, lookup_key, status,
          current_period_end, cancel_at_period_end, scheduled_lookup_key,
          created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (id) DO UPDATE SET
          stripe_customer_id = EXCLUDED.stripe_customer_id,
          lookup_key = EXCLUDED.lookup_key,
          status = EXCLUDED.status,
          current_period_end = EXCLUDED.current_period_end,
          cancel_at_period_end = EXCLUDED.cancel_at_period_end,
          scheduled_lookup_key = EXCLUDED.scheduled_lookup_key,
          updated_at = EXCLUDED.updated_at;
      `,
      values: [
        record.id,
        record.userId,
        record.stripeCustomerId,
        record.lookupKey,
        record.status,
        record.currentPeriodEnd.toISOString(),
        record.cancelAtPeriodEnd,
        record.scheduledLookupKey,
        timestamp,
        timestamp,
      ],
    })
  }

  async findLiveByUser(userId: string): Promise<SubscriptionRecord | null> {
    const result = await this.executor.query<SubscriptionRow>({
      text: `
        SELECT id, user_id, stripe_customer_id, lookup_key, status,
               current_period_end, cancel_at_period_end, scheduled_lookup_key
        FROM stripe_subscriptions
        WHERE user_id = $1
          AND status IN ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'paused')
        LIMIT 1;
      `,
      values: [userId],
    })

    const [row] = result.rows
    if (!row) {
      return null
    }
    return {
      id: row.id,
      userId: row.user_id,
      stripeCustomerId: row.stripe_customer_id,
      lookupKey: row.lookup_key,
      status: row.status,
      currentPeriodEnd: new Date(row.current_period_end),
      cancelAtPeriodEnd: row.cancel_at_period_end,
      scheduledLookupKey: row.scheduled_lookup_key,
    }
  }
}
