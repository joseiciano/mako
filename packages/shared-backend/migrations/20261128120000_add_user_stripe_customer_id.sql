-- Migration: 20261128120000_add_user_stripe_customer_id.sql
-- Links each user to at most one Stripe Customer. Nullable: the Customer is created on first need.
-- Plain nullable column, no default, so Better Auth inserts are unaffected.
ALTER TABLE "user"
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;

-- One Customer belongs to at most one user; rows without a Customer are not indexed.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_stripe_customer_id
  ON "user" (stripe_customer_id)
  WHERE stripe_customer_id IS NOT NULL;
