-- Phase 2 of the proof workflow: reminders and review requests.
-- Run in the Supabase SQL editor AFTER proofs-migration.sql.
-- Idempotent: safe to run more than once. It only ADDS empty columns:
-- existing orders and proofs are not changed.
--
-- To undo: ALTER TABLE order_proofs DROP COLUMN reminder_48_at, DROP COLUMN reminder_96_at, DROP COLUMN flagged_at;
--          ALTER TABLE orders DROP COLUMN photo_reminder_at, DROP COLUMN photo_flagged_at, DROP COLUMN review_request_sent_at;

-- Proofs waiting for the customer: when each reminder went out, and when the
-- order was flagged for you after a week without an answer.
ALTER TABLE order_proofs ADD COLUMN IF NOT EXISTS reminder_48_at TIMESTAMPTZ;
ALTER TABLE order_proofs ADD COLUMN IF NOT EXISTS reminder_96_at TIMESTAMPTZ;
ALTER TABLE order_proofs ADD COLUMN IF NOT EXISTS flagged_at TIMESTAMPTZ;

-- Orders waiting for the customer's photo, and the review request.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS photo_reminder_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS photo_flagged_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS review_request_sent_at TIMESTAMPTZ;
