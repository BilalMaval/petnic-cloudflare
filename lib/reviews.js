import { createHash } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isMissingTable, isUniqueViolation, isUuid } from '@/lib/coupons';

// Server-only review logic. Reviewer emails never leave this file except
// towards the signed-in admin.

export { isMissingTable, isUuid };
export const SETUP_MESSAGE = 'The reviews table is missing. Run reviews-migration.sql in your database console first.';
export const PAGE_SIZE = 5;
export const FILTERS = ['all', 'newest', '5', 'low'];
const DAILY_LIMIT = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Reviews containing links wait for the admin: that is what spam looks like.
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|ru|xyz|top|info|biz|io|shop)\b)/i;
const PUBLIC_COLUMNS = 'id, rating, title, comment, name, verified, created_at';

const sha = (s) => createHash('sha256').update(s).digest('hex');
// Single-line fields: no control characters, collapsed spaces.
const line = (v) => String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
const block = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').replace(/\n{3,}/g, '\n\n').trim();

// Pages that show stars. A failed refresh is harmless: they also refresh on a timer.
export function refreshProductPages(slug) {
  const paths = [['/'], ['/shop'], ['/digital-downloads'], ['/print-on-demand'], ['/shop/[category]', 'page']];
  paths.push(slug ? [`/product/${slug}`] : ['/product/[slug]', 'page']);
  for (const args of paths) {
    try { revalidatePath(...args); } catch (e) { console.error('revalidate failed:', args[0], e?.message); }
  }
}

// Approved reviews for one product, plus count, average and star breakdown.
export async function listReviews(productId, { filter = 'all', offset = 0 } = {}) {
  const supabase = getSupabaseAdmin();
  const base = (columns, options) => supabase.from('reviews').select(columns, options).eq('product_id', productId).eq('approved', true);

  const counts = await Promise.all([5, 4, 3, 2, 1].map((star) => base('id', { count: 'exact', head: true }).eq('rating', star)));
  const failed = counts.find((c) => c.error);
  // A head request carries no error details, so confirm with a normal one.
  let query = base(PUBLIC_COLUMNS, { count: 'exact' });
  if (filter === '5') query = query.eq('rating', 5);
  if (filter === 'low') query = query.lte('rating', 2);
  // "All" leads with verified buyers; "Newest" is strictly by date.
  if (filter !== 'newest') query = query.order('verified', { ascending: false });
  query = query.order('created_at', { ascending: false }).order('id').range(offset, offset + PAGE_SIZE - 1);
  const { data, count, error } = await query;
  if (error) return { error };
  if (failed) return { error: failed.error };

  const breakdown = Object.fromEntries([5, 4, 3, 2, 1].map((star, i) => [star, counts[i].count || 0]));
  const total = Object.values(breakdown).reduce((a, b) => a + b, 0);
  const sum = Object.entries(breakdown).reduce((a, [star, n]) => a + Number(star) * n, 0);
  return {
    reviews: data || [],
    matching: count || 0,
    summary: { count: total, average: total ? Math.round((sum / total) * 10) / 10 : 0, breakdown },
  };
}

// Does the server have proof that this visitor paid for this product?
// Accepts a checkout reference (known only to the buyer) or a signed-in
// account whose verified email has a paid order. A typed email proves nothing.
async function findPurchase(supabase, productId, { sessionId, user }) {
  const bought = (tx) => tx && tx.payment_status === 'paid' && Number(tx.amount) > 0
    && (tx.metadata?.items || []).some((i) => i.product_id === productId);
  const columns = 'session_id, amount, payment_status, user_email, metadata';

  if (sessionId) {
    const { data } = await supabase.from('payment_transactions').select(columns).eq('session_id', String(sessionId).slice(0, 255)).maybeSingle();
    if (bought(data)) return { orderRef: data.session_id, email: data.user_email };
  }
  if (user?.userId && isUuid(user.userId)) {
    const { data: account } = await supabase.from('users').select('email, email_verified').eq('id', user.userId).maybeSingle();
    if (account?.email && account.email_verified) {
      const pattern = account.email.replace(/[\\%_]/g, (c) => `\\${c}`);
      const { data: txs } = await supabase.from('payment_transactions').select(columns).ilike('user_email', pattern).eq('payment_status', 'paid').limit(100);
      const tx = (txs || []).find(bought);
      if (tx) return { orderRef: tx.session_id, email: account.email };
    }
  }
  return null;
}

// Validates and stores a review. Returns { status, body }.
export async function submitReview(input, { ip, user }) {
  const body = input && typeof input === 'object' ? input : {};
  const fail = (error, status = 400) => ({ status, body: { error } });

  const productId = String(body.productId || '');
  if (!isUuid(productId)) return fail('Unknown product');
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail('Choose a rating from 1 to 5 stars');
  const name = line(body.name);
  if (!name) return fail('Enter your name');
  if (name.length > 60) return fail('Name must be 60 characters or fewer');
  const title = line(body.title);
  if (title.length > 120) return fail('Title must be 120 characters or fewer');
  const comment = block(body.comment);
  if (comment.length > 2000) return fail('Review must be 2000 characters or fewer');
  let email = line(body.email).toLowerCase();
  if (email && (email.length > 200 || !EMAIL_RE.test(email))) return fail('Enter a valid email address or leave it empty');

  const supabase = getSupabaseAdmin();
  const { data: product } = await supabase.from('products').select('id, slug').eq('id', productId).maybeSingle();
  if (!product) return fail('Unknown product', 404);

  const ipHash = sha(`${process.env.SUPABASE_SERVICE_ROLE_KEY || ''}:${ip}`);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = await supabase.from('reviews').select('product_id').eq('ip_hash', ipHash).gte('created_at', since).limit(DAILY_LIMIT);
  if (recent.error) {
    if (isMissingTable(recent.error)) return fail('Reviews are not available yet', 503);
    throw recent.error;
  }

  const purchase = await findPurchase(supabase, productId, { sessionId: body.sessionId, user });
  // Buyers are limited by their order; everyone else by address per day.
  if (!purchase) {
    if (recent.data.some((r) => r.product_id === productId)) return fail('You have already reviewed this product', 409);
    if (recent.data.length >= DAILY_LIMIT) return fail('Too many reviews today. Please try again tomorrow.', 429);
  }
  if (purchase?.email) email = purchase.email.toLowerCase();

  const approved = !LINK_RE.test(`${name} ${title} ${comment}`);
  const { data, error } = await supabase.from('reviews').insert({
    product_id: productId,
    rating,
    name,
    title: title || null,
    comment: comment || null,
    email: email || null,
    verified: !!purchase,
    order_ref: purchase?.orderRef || null,
    approved,
    source: ['product_page', 'order', 'free_download'].includes(body.source) ? body.source : 'product_page',
    ip_hash: ipHash,
    // Short ratings with no words are naturally alike, so the name and the
    // visitor are part of what makes a post "the same".
    content_hash: sha(comment.length >= 20 ? comment.toLowerCase() : `${ipHash}|${name.toLowerCase()}|${rating}|${title}|${comment}`.toLowerCase()),
  }).select(PUBLIC_COLUMNS).single();

  if (error) {
    if (isUniqueViolation(error)) return fail('You have already reviewed this product', 409);
    if (isMissingTable(error)) return fail('Reviews are not available yet', 503);
    throw error;
  }
  if (approved) refreshProductPages(product.slug);
  return { status: 201, body: { review: approved ? data : null, pending: !approved } };
}
