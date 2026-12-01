import { randomBytes } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase';
import { sendEmail, escapeHtml } from '@/lib/email';
import { isMissingTable, isUniqueViolation, normalizeCode } from '@/lib/coupons';

// Server-only subscriber logic: sign up -> confirm by email -> receive the
// reward. Confirming proves the address belongs to the person, so a reward
// can't be farmed with made-up addresses and nobody gets signed up by others.

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.petnicstudio.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_AFTER_MS = 2 * 60 * 1000;
const TOKEN_RE = /^[a-f0-9]{48}$/;

export const SETUP_MESSAGE = 'Subscriber tables are missing. Run subscribers-migration.sql in your database console first.';
export { isMissingTable };

export const cleanEmail = (v) => String(v ?? '').trim().toLowerCase();
export const isValidEmail = (v) => v.length <= 200 && EMAIL_RE.test(v);

// The saved offer, or null when the tables don't exist yet.
export async function getOffer() {
  const { data, error } = await getSupabaseAdmin().from('subscriber_offer').select('*').eq('id', 1).maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data;
}

// What a new sign-up is promised under the current offer.
function rewardFromOffer(offer) {
  if (offer?.is_enabled && offer.reward_type === 'free_product' && offer.product_id) {
    return { reward_type: 'free_product', reward_product_id: offer.product_id, reward_coupon_code: null };
  }
  if (offer?.is_enabled && offer.reward_type === 'coupon' && offer.coupon_code) {
    return { reward_type: 'coupon', reward_product_id: null, reward_coupon_code: offer.coupon_code };
  }
  return { reward_type: null, reward_product_id: null, reward_coupon_code: null };
}

// The reward as shown to its owner: a private download link or a coupon code.
export async function describeReward(subscriber) {
  if (subscriber.reward_type === 'coupon' && subscriber.reward_coupon_code) {
    return { type: 'coupon', code: subscriber.reward_coupon_code };
  }
  if (subscriber.reward_type === 'free_product' && subscriber.reward_product_id) {
    const { data } = await getSupabaseAdmin().from('products')
      .select('name, download_file_url').eq('id', subscriber.reward_product_id).maybeSingle();
    if (data?.download_file_url) {
      return { type: 'free_product', productId: subscriber.reward_product_id, title: data.name, downloadUrl: `/api/subscribe/download?token=${subscriber.token}` };
    }
  }
  return null;
}

function layout(subscriber, inner) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A2E;">
      ${inner}
      <p style="color:#999; font-size:12px; margin-top:32px;">You received this because this address was entered on petnicstudio.com.
      <a href="${SITE_URL}/subscribe/unsubscribe?token=${subscriber.token}" style="color:#999;">Unsubscribe</a></p>
    </div>`;
}
const button = (href, label) =>
  `<p style="margin:28px 0;"><a href="${href}" style="background:#F97316; color:#fff; padding:14px 28px; border-radius:8px; text-decoration:none; font-weight:bold; display:inline-block;">${label}</a></p>`;

function sendConfirmationEmail(subscriber) {
  const hasReward = !!subscriber.reward_type;
  return sendEmail({
    to: subscriber.email,
    subject: hasReward ? 'Confirm your email to get your gift' : 'Please confirm your subscription',
    htmlContent: layout(subscriber, `
      <h2>One quick step</h2>
      <p>Confirm your email address${hasReward ? ' and your gift is yours' : ' to join our pet-loving community'}.</p>
      ${button(`${SITE_URL}/subscribe/confirm?token=${subscriber.token}`, hasReward ? 'Confirm and get my gift' : 'Confirm my email')}
      <p style="color:#4A4A68;">If you didn't ask for this, ignore this email and nothing will happen.</p>`),
  });
}

async function sendRewardEmail(subscriber) {
  const reward = await describeReward(subscriber);
  let inner = '<h2>You are subscribed</h2><p>Thank you for joining us. Look out for pet care tips and offers.</p>';
  if (reward?.type === 'free_product') {
    inner = `<h2>Your free gift is ready</h2><p><strong>${escapeHtml(reward.title)}</strong></p>${button(`${SITE_URL}${reward.downloadUrl}`, 'Download my gift')}`;
  } else if (reward?.type === 'coupon') {
    inner = `<h2>Here is your discount code</h2>
      <p style="font-size:24px; font-weight:bold; letter-spacing:2px; background:#FFF7ED; padding:16px; border-radius:8px; text-align:center;">${escapeHtml(reward.code)}</p>
      <p>Enter it in your cart or at checkout.</p>${button(`${SITE_URL}/shop`, 'Start shopping')}`;
  }
  return sendEmail({
    to: subscriber.email,
    subject: reward ? 'Your Petnic Studio gift' : 'Welcome to Petnic Studio',
    htmlContent: layout(subscriber, inner),
  });
}

// Sign up (or ask again). The response never reveals whether an address was
// already on the list: in every case "check your email".
export async function subscribe(rawEmail, source) {
  const email = cleanEmail(rawEmail);
  if (!isValidEmail(email)) return { status: 400, body: { error: 'Enter a valid email address' } };

  const supabase = getSupabaseAdmin();
  const offer = await getOffer();
  if (offer === null) return { status: 503, body: { error: 'Sign-up is not available yet', setupRequired: true } };

  const done = { status: 200, body: { success: true, message: 'Check your email to confirm. Look in spam if you don’t see it.' } };
  const find = () => supabase.from('subscribers').select('*').eq('email', email).maybeSingle();

  let { data: row, error } = await find();
  if (error) throw error;

  if (!row) {
    const insert = await supabase.from('subscribers').insert({
      email,
      token: randomBytes(24).toString('hex'),
      source: String(source || 'website').slice(0, 40),
      ...rewardFromOffer(offer),
    }).select('*').single();
    if (insert.error && !isUniqueViolation(insert.error)) throw insert.error;
    // Two clicks at once: the other request created the row and sends the mail.
    if (insert.error) return done;
    row = insert.data;
  } else {
    // Don't let anyone flood an inbox by resubmitting the form.
    if (row.last_sent_at && Date.now() - new Date(row.last_sent_at).getTime() < RESEND_AFTER_MS) return done;
    const patch = {};
    if (row.status === 'unsubscribed') Object.assign(patch, { status: 'pending', unsubscribed_at: null });
    // Someone who joined while no offer was running gets the current one.
    if (!row.reward_type) Object.assign(patch, rewardFromOffer(offer));
    if (Object.keys(patch).length) {
      const update = await supabase.from('subscribers').update(patch).eq('id', row.id).select('*').single();
      if (update.error) throw update.error;
      row = update.data;
    }
  }

  const sent = row.status === 'confirmed' ? await sendRewardEmail(row) : await sendConfirmationEmail(row);
  if (!sent.success) {
    console.error('subscriber email not sent:', sent.error);
    return { status: 502, body: { error: 'We couldn’t send the email just now. Please try again in a few minutes.' } };
  }
  await supabase.from('subscribers').update({ last_sent_at: new Date().toISOString() }).eq('id', row.id);
  return done;
}

export async function findByToken(token) {
  if (!TOKEN_RE.test(String(token || ''))) return null;
  const { data, error } = await getSupabaseAdmin().from('subscribers').select('*').eq('token', token).maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return data;
}

const BAD_LINK = { status: 404, body: { error: 'This link is not valid' } };

export async function confirmSubscriber(token) {
  const row = await findByToken(token);
  if (!row) return BAD_LINK;
  if (row.status === 'unsubscribed') return { status: 410, body: { error: 'This address has unsubscribed. Sign up again to rejoin.' } };

  const supabase = getSupabaseAdmin();
  // Conditional update: only the first confirmation sends the reward email.
  const { data: first, error } = await supabase.from('subscribers')
    .update({ status: 'confirmed', confirmed_at: new Date().toISOString() })
    .eq('id', row.id).eq('status', 'pending').select('*').maybeSingle();
  if (error) throw error;
  if (first) {
    const sent = await sendRewardEmail(first);
    if (!sent.success) console.error('reward email not sent:', sent.error);
  }
  return { status: 200, body: { success: true, reward: await describeReward(first || row) } };
}

export async function unsubscribe(token) {
  const row = await findByToken(token);
  if (!row) return BAD_LINK;
  const { error } = await getSupabaseAdmin().from('subscribers')
    .update({ status: 'unsubscribed', unsubscribed_at: new Date().toISOString() }).eq('id', row.id);
  if (error) throw error;
  return { status: 200, body: { success: true } };
}

// Validates the admin's offer form. Returns { error } or { values }.
export async function parseOfferInput(body) {
  const b = body || {};
  const supabase = getSupabaseAdmin();
  const enabled = !!b.isEnabled;
  const type = b.rewardType === 'coupon' ? 'coupon' : 'free_product';
  const field = (v, label, max) => {
    const s = String(v ?? '').trim();
    if (!s) return { error: `${label} is required` };
    if (s.length > max) return { error: `${label} must be ${max} characters or fewer` };
    return { value: s };
  };
  const headline = field(b.headline, 'Headline', 80);
  const description = field(b.description, 'Description', 240);
  const buttonText = field(b.buttonText, 'Button text', 40);
  for (const f of [headline, description, buttonText]) if (f.error) return { error: f.error };
  const delay = Number(b.delaySeconds);
  if (!Number.isInteger(delay) || delay < 3 || delay > 300) return { error: 'Popup delay must be between 3 and 300 seconds' };

  const productId = String(b.productId || '').trim() || null;
  const couponCode = normalizeCode(b.couponCode) || null;

  // An offer can only be switched on when its reward can really be delivered.
  if (enabled && type === 'free_product') {
    if (!productId) return { error: 'Choose the free product' };
    const { data } = await supabase.from('products').select('download_file_url').eq('id', productId).maybeSingle();
    if (!data?.download_file_url) return { error: 'That product has no download file. Upload its file in Products first.' };
  }
  if (enabled && type === 'coupon') {
    if (!couponCode) return { error: 'Choose a coupon' };
    const { data } = await supabase.from('coupons').select('code, is_active, expires_at');
    const coupon = (data || []).find((c) => normalizeCode(c.code) === couponCode);
    if (!coupon || !coupon.is_active) return { error: 'That coupon does not exist or is switched off' };
    if (coupon.expires_at && new Date(coupon.expires_at) <= new Date()) return { error: 'That coupon has expired' };
  }

  return {
    values: {
      is_enabled: enabled,
      reward_type: type,
      product_id: productId,
      coupon_code: couponCode,
      headline: headline.value,
      description: description.value,
      button_text: buttonText.value,
      delay_seconds: delay,
      updated_at: new Date().toISOString(),
    },
  };
}
