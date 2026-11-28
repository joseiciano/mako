-- Key credit grants by a general Stripe source ID (PaymentIntent, Checkout Session, or invoice).
-- Existing rows are backfilled from stripe_payment_intent_id, then both new columns become NOT NULL.

ALTER TABLE credit_transactions
  ADD COLUMN IF NOT EXISTS stripe_source_id TEXT,
  ADD COLUMN IF NOT EXISTS source_type TEXT;

UPDATE credit_transactions
SET stripe_source_id = stripe_payment_intent_id,
    source_type = 'payment_intent'
WHERE stripe_source_id IS NULL
   OR source_type IS NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM credit_transactions
    WHERE stripe_source_id IS NULL
       OR source_type IS NULL
  ) THEN
    RAISE EXCEPTION 'credit_transactions stripe source nulls remain';
  END IF;
END
$$;

ALTER TABLE credit_transactions
  ALTER COLUMN stripe_source_id SET NOT NULL,
  ALTER COLUMN source_type SET NOT NULL,
  ALTER COLUMN stripe_payment_intent_id DROP NOT NULL;

ALTER TABLE credit_transactions
  DROP CONSTRAINT IF EXISTS credit_transactions_source_type_check;

ALTER TABLE credit_transactions
  ADD CONSTRAINT credit_transactions_source_type_check
  CHECK (source_type IN ('payment_intent', 'checkout_session', 'invoice'));

-- Prevent duplicate Stripe events for the same source from granting credits twice.
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_transactions_stripe_source_id
  ON credit_transactions (stripe_source_id);
