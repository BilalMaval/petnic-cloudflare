-- Product reviews. Run in the Supabase SQL editor. Idempotent.
--
-- What this changes:
--   1. Creates ONE new table, "reviews".
--   2. Adds a trigger so each product's existing "rating" and "review_count"
--      columns are calculated from visible reviews. Those two columns are only
--      changed for a product when one of its reviews is added, edited or
--      deleted. Nothing else in your data changes when you run this script.
--
-- To undo: DROP TABLE reviews; DROP FUNCTION refresh_product_rating() CASCADE;

CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT CHECK (char_length(title) <= 120),
  comment TEXT CHECK (char_length(comment) <= 2000),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  -- Private: never sent to the public website.
  email TEXT CHECK (char_length(email) <= 200),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  approved BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'product_page',
  order_ref TEXT,            -- checkout reference behind a verified review
  ip_hash TEXT,              -- one-way hash, used only to limit spam
  content_hash TEXT NOT NULL, -- blocks the same text being posted twice
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Duplicate protection.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_one_per_email ON reviews (product_id, lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_one_per_order ON reviews (product_id, order_ref) WHERE order_ref IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_same_content ON reviews (product_id, content_hash);

CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews (product_id, approved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_ip ON reviews (ip_hash, created_at);

CREATE OR REPLACE FUNCTION refresh_product_rating() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  target UUID;
BEGIN
  FOR target IN
    SELECT DISTINCT id FROM (VALUES
      (CASE WHEN TG_OP <> 'DELETE' THEN NEW.product_id END),
      (CASE WHEN TG_OP <> 'INSERT' THEN OLD.product_id END)
    ) AS t(id) WHERE id IS NOT NULL
  LOOP
    UPDATE products p
       SET rating = COALESCE(s.average, 0), review_count = s.total
      FROM (SELECT ROUND(AVG(rating)::numeric, 1) AS average, COUNT(*)::int AS total
              FROM reviews WHERE product_id = target AND approved) s
     WHERE p.id = target;
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_reviews_rating ON reviews;
CREATE TRIGGER trg_reviews_rating
  AFTER INSERT OR UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION refresh_product_rating();

-- Row-level security ON with NO policies: only the server (service role)
-- can read or write, so the public key can never read reviewer emails.
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
