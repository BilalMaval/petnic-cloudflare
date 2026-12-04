-- Customer uploads, order history and fulfillment tracking.
-- Run in the Supabase SQL editor. Idempotent: safe to run more than once.
-- Supabase may warn about the word ALTER: this script only ADDS things.
--
-- What it changes:
--   1. Creates a PRIVATE storage bucket "order-uploads" (customer photos/files).
--   2. Creates two new tables: order_uploads and order_events.
--   3. Adds six EMPTY columns to the existing "orders" table (carrier,
--      tracking_number, tracking_url, shipped_at, delivered_at, internal_note).
--      Existing orders and their data are not changed.
--
-- To undo: DROP TABLE order_events, order_uploads;
--          ALTER TABLE orders DROP COLUMN carrier, DROP COLUMN tracking_number,
--            DROP COLUMN tracking_url, DROP COLUMN shipped_at,
--            DROP COLUMN delivered_at, DROP COLUMN internal_note;
--          (and delete the bucket in Storage)

-- 1. Private bucket: only the server can read it; the admin sees files
--    through short-lived links. Customers upload with one-time upload links.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'order-uploads', 'order-uploads', FALSE, 15728640,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- 2. Files customers send with an order.
CREATE TABLE IF NOT EXISTS order_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- pending: upload link issued; ready: file checked; attached: part of an order
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'attached')),
  storage_path TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT,
  size_bytes BIGINT,
  session_id TEXT,            -- checkout reference of the order it belongs to
  order_id UUID REFERENCES orders(id) ON DELETE SET NULL,
  product_id UUID,
  review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'needs_new')),
  admin_note TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attached_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_order_uploads_order ON order_uploads (order_id);
CREATE INDEX IF NOT EXISTS idx_order_uploads_session ON order_uploads (session_id);
CREATE INDEX IF NOT EXISTS idx_order_uploads_cleanup ON order_uploads (status, created_at);
CREATE INDEX IF NOT EXISTS idx_order_uploads_ip ON order_uploads (ip_hash, created_at);

-- 3. Order history shown to the admin ("paid", "shipped", "photo approved"...).
CREATE TABLE IF NOT EXISTS order_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events (order_id, created_at);

-- 4. Shipping details on orders (all empty until you fill them in).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS carrier TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS internal_note TEXT;

-- Row-level security ON with NO policies: only the server (service role)
-- can read or write these tables.
ALTER TABLE order_uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_events ENABLE ROW LEVEL SECURITY;
