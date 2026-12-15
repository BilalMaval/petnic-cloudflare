-- Artwork proofs and customer approval (phase 1 of the proof workflow).
-- Run in the Supabase SQL editor. Idempotent: safe to run more than once.
-- Supabase may warn about the words ALTER / DROP: read the list below.
--
-- What it changes:
--   1. Creates a PRIVATE storage bucket "order-proofs" (finished artwork:
--      a watermarked preview for the customer and the clean hi-res file).
--   2. Creates two NEW tables: order_proofs and order_proof_files.
--   3. Adds EMPTY columns: orders.revision_count, order_uploads.width/height.
--      Existing orders and files are not changed.
--   4. Allows the new order statuses (photo_review, photo_reupload_requested,
--      art_in_progress, proof_sent, revision_requested, approved,
--      in_production). If your orders table has a CHECK rule that lists the
--      allowed statuses, that one rule is replaced by a wider one. Nothing
--      else is dropped. If status is an enum type, the values are added.
--
-- To undo: DROP TABLE order_proof_files, order_proofs;
--          ALTER TABLE orders DROP COLUMN revision_count;
--          ALTER TABLE order_uploads DROP COLUMN width, DROP COLUMN height;
--          (and delete the bucket in Storage)

-- 1. Private bucket: only the server reads it; people see files through
--    short-lived links.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'order-proofs', 'order-proofs', FALSE, 26214400,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- 2. One row per proof version, and its image files (1 to 3 options).
CREATE TABLE IF NOT EXISTS order_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  -- draft: uploaded, not sent yet; sent: waiting for the customer
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'approved', 'changes_requested', 'superseded')),
  note TEXT,                  -- message to the customer, shown with the proof
  customer_notes TEXT,        -- what the customer asked to change
  token TEXT UNIQUE,          -- secret part of the customer's proof link
  chosen_file_id UUID,        -- the option the customer approved
  sent_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, version)
);
CREATE INDEX IF NOT EXISTS idx_order_proofs_order ON order_proofs (order_id, version);

CREATE TABLE IF NOT EXISTS order_proof_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proof_id UUID NOT NULL REFERENCES order_proofs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  original_name TEXT,
  preview_path TEXT NOT NULL,   -- watermarked, low resolution (customer sees this)
  hires_path TEXT NOT NULL,     -- clean original (only you can open it)
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_proof_files_proof ON order_proof_files (proof_id, position);

-- 3. Empty columns.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS revision_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_uploads ADD COLUMN IF NOT EXISTS width INTEGER;
ALTER TABLE order_uploads ADD COLUMN IF NOT EXISTS height INTEGER;

-- Row-level security ON with NO policies: only the server (service role)
-- can read or write these tables.
ALTER TABLE order_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_proof_files ENABLE ROW LEVEL SECURITY;

-- 4. The new statuses.
DO $$
DECLARE
  c RECORD;
  col_type TEXT;
  type_name TEXT;
  v TEXT;
BEGIN
  SELECT data_type, udt_name INTO col_type, type_name
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'status';

  IF col_type = 'USER-DEFINED' THEN
    -- status is an enum type: add the new values.
    FOREACH v IN ARRAY ARRAY['photo_review', 'photo_reupload_requested', 'art_in_progress', 'proof_sent', 'revision_requested', 'approved', 'in_production'] LOOP
      EXECUTE format('ALTER TYPE %I ADD VALUE IF NOT EXISTS %L', type_name, v);
    END LOOP;
  ELSE
    -- status is text: replace the rule that lists the allowed values, if there is one.
    FOR c IN
      SELECT conname FROM pg_constraint
       WHERE conrelid = 'public.orders'::regclass AND contype = 'c'
         AND pg_get_constraintdef(oid) ~ '(\(status = ANY|\(status\)::text = ANY)'
    LOOP
      EXECUTE format('ALTER TABLE orders DROP CONSTRAINT %I', c.conname);
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.orders'::regclass AND conname = 'orders_status_check') THEN
      ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN (
        'pending', 'paid', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded',
        'photo_review', 'photo_reupload_requested', 'art_in_progress', 'proof_sent',
        'revision_requested', 'approved', 'in_production'
      ));
    END IF;
  END IF;
END $$;
