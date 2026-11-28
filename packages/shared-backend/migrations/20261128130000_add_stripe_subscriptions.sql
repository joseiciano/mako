-- Migration: 20261128130000_add_stripe_subscriptions.sql
-- Mirrors each Stripe subscription in Postgres so the app never calls Stripe to render billing.
-- Rows are upserted from the subscription retrieved from Stripe. Ids and timestamps are set in code.
CREATE TABLE IF NOT EXISTS stripe_subscriptions (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES "user"(id),
  stripe_customer_id TEXT NOT NULL,
  lookup_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  current_period_end TIMESTAMPTZ NOT NULL,
  cancel_at_period_end BOOLEAN NOT NULL,
  scheduled_lookup_key TEXT,
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);

-- At most one live subscription per user.
CREATE UNIQUE INDEX IF NOT EXISTS idx_stripe_subscriptions_live_user
  ON stripe_subscriptions (user_id)
  WHERE status IN ('incomplete', 'trialing', 'active', 'past_due', 'unpaid', 'paused');

CREATE INDEX IF NOT EXISTS idx_stripe_subscriptions_stripe_customer_id
  ON stripe_subscriptions (stripe_customer_id);
