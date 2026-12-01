-- Subscriber offers: TWO new tables only. No existing table or data is touched.
-- Idempotent - safe to run more than once. Run in the Supabase SQL editor.
-- The offer starts switched OFF; turn it on in Admin -> Subscribers.

-- One row holding the current offer.
CREATE TABLE IF NOT EXISTS subscriber_offer (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reward_type TEXT NOT NULL DEFAULT 'free_product' CHECK (reward_type IN ('free_product', 'coupon')),
  product_id UUID,
  coupon_code TEXT,
  headline TEXT NOT NULL DEFAULT 'Get a free gift for your pet',
  description TEXT NOT NULL DEFAULT 'Join our pet-loving community and we will email you a free download.',
  button_text TEXT NOT NULL DEFAULT 'Send my free gift',
  delay_seconds INTEGER NOT NULL DEFAULT 12 CHECK (delay_seconds BETWEEN 3 AND 300),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO subscriber_offer (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  token TEXT NOT NULL,
  source TEXT,
  -- What this person was promised, fixed at sign-up time.
  reward_type TEXT CHECK (reward_type IN ('free_product', 'coupon')),
  reward_product_id UUID,
  reward_coupon_code TEXT,
  download_count INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ,
  unsubscribed_at TIMESTAMPTZ
);

-- One sign-up per email address (stored lower-case), one private link token each.
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscribers_email ON subscribers (email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscribers_token ON subscribers (token);
CREATE INDEX IF NOT EXISTS idx_subscribers_created ON subscribers (created_at DESC);

-- Row-level security ON with NO policies: only the server (service role)
-- can read or write, so the public key can never list email addresses.
ALTER TABLE subscriber_offer ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscribers ENABLE ROW LEVEL SECURITY;
