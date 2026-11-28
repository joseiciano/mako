import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

describe('stripe_subscriptions schema readiness', function stripeSubscriptionsSchemaSuite() {
  let sql: string
  let schemaDoc: string

  beforeAll(async function setup() {
    sql = normalizeWhitespace(
      await readFile(new URL('../../migrations/20261128130000_add_stripe_subscriptions.sql', import.meta.url), 'utf8'),
    )
    schemaDoc = normalizeWhitespace(
      await readFile(new URL('../../../../docs/system/system-design/db-schemas.md', import.meta.url), 'utf8'),
    )
  })

  it('creates the table with the full column set and no database defaults', function testColumns() {
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS stripe_subscriptions')
    for (const column of [
      'id TEXT PRIMARY KEY',
      'user_id UUID NOT NULL REFERENCES "user"(id)',
      'stripe_customer_id TEXT NOT NULL',
      'lookup_key TEXT NOT NULL',
      'status TEXT NOT NULL',
      'current_period_end TIMESTAMPTZ NOT NULL',
      'cancel_at_period_end BOOLEAN NOT NULL',
      'scheduled_lookup_key TEXT,',
      'created_at TIMESTAMPTZ NOT NULL',
      'updated_at TIMESTAMPTZ NOT NULL',
    ]) {
      expect(sql).toContain(column)
    }
    expect(sql).not.toContain('DEFAULT')
  })

  it('limits status to Stripe statuses with text plus CHECK', function testStatusCheck() {
    expect(sql).toContain(
      "CHECK (status IN ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused'))",
    )
  })

  it('allows one live subscription per user and indexes the customer id', function testIndexes() {
    expect(sql).toContain(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_stripe_subscriptions_live_user ON stripe_subscriptions (user_id) WHERE status IN ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'paused');",
    )
    expect(sql).toContain(
      'CREATE INDEX IF NOT EXISTS idx_stripe_subscriptions_stripe_customer_id ON stripe_subscriptions (stripe_customer_id);',
    )
  })

  it('documents the table, indexes, and foreign key in db-schemas.md', function testDocs() {
    expect(schemaDoc).toContain('### Stripe_Subscriptions')
    expect(schemaDoc).toContain('`idx_stripe_subscriptions_live_user` unique on (`user_id`)')
    expect(schemaDoc).toContain('`idx_stripe_subscriptions_stripe_customer_id` on (`stripe_customer_id`)')
    expect(schemaDoc).toContain('(Foreign Key -> `"user".id`)')
  })
})
