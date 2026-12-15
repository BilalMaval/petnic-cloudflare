import { getSupabaseAdmin } from '@/lib/supabase';
import { sendEmail, escapeHtml } from '@/lib/email';
import { logEvent } from '@/lib/order-uploads';
import { isUuid } from '@/lib/coupons';
import { STATUSES, STATUS_LABELS, usesProofFlow } from '@/lib/order-statuses';
import { waitingProofLink } from '@/lib/proofs';

// Fulfillment: statuses, carriers, tracking and the emails customers get.

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.petnicstudio.com';

// paid -> processing (being made) -> shipped -> delivered
export { STATUSES, STATUS_LABELS };

export const CARRIERS = {
  usps: { name: 'USPS', url: (n) => `https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(n)}` },
  ups: { name: 'UPS', url: (n) => `https://www.ups.com/track?tracknum=${encodeURIComponent(n)}` },
  fedex: { name: 'FedEx', url: (n) => `https://www.fedex.com/fedextrack/?trknbr=${encodeURIComponent(n)}` },
  dhl: { name: 'DHL', url: (n) => `https://www.dhl.com/global-en/home/tracking.html?tracking-id=${encodeURIComponent(n)}` },
  royalmail: { name: 'Royal Mail', url: (n) => `https://www.royalmail.com/track-your-item#/tracking-results/${encodeURIComponent(n)}` },
  canadapost: { name: 'Canada Post', url: (n) => `https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor=${encodeURIComponent(n)}` },
  other: { name: 'Other', url: () => null },
};

// Only web addresses can be a tracking link: never javascript: or data:.
const safeUrl = (v) => {
  try {
    const u = new URL(String(v));
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null;
  } catch { return null; }
};

export function trackingLink(carrier, number, customUrl) {
  return safeUrl(customUrl) || (CARRIERS[carrier]?.url(number) ?? null);
}

// Works out, for orders saved before items carried flags, which are digital
// downloads and which are made-to-order (and so need the customer's photo).
export async function resolveDigital(orders) {
  const idsOf = (o) => (o.items?.length ? o.items.map((i) => i.product_id) : [o.product_id]).filter(Boolean);
  const ids = [...new Set(orders.flatMap(idsOf))];
  let digital = new Set();
  let pod = new Set();
  if (ids.length) {
    const { data } = await getSupabaseAdmin().from('products').select('id, collections(slug)').in('id', ids);
    digital = new Set((data || []).filter((p) => p.collections?.slug === 'digital').map((p) => p.id));
    pod = new Set((data || []).filter((p) => p.collections?.slug === 'pod').map((p) => p.id));
  }
  return orders.map((o) => {
    const productIds = idsOf(o);
    return {
      ...o,
      is_digital: o.is_digital || (productIds.length > 0 && productIds.every((id) => digital.has(id))),
      wants_photo: !!o.custom_order || (o.items || []).some((i) => i.requires_photo || i.custom) || productIds.some((id) => pod.has(id)),
    };
  });
}

const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, max);

// Applies an admin change to an order. `patch` may hold status, carrier,
// trackingNumber, trackingUrl, internalNote. Returns { status, body }.
export async function updateOrder(orderId, patch, { actor = 'admin', notify = false } = {}) {
  if (!isUuid(orderId)) return { status: 400, body: { error: 'Invalid order id' } };
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return { status: 404, body: { error: 'Order not found' } };

  const update = {};
  const notes = [];
  if (patch.status !== undefined) {
    if (!STATUSES.includes(patch.status)) return { status: 400, body: { error: 'Unknown status' } };
    if (patch.status !== order.status) {
      update.status = patch.status;
      notes.push(['status', `Status changed to ${STATUS_LABELS[patch.status]}`]);
      if (patch.status === 'shipped' && !order.shipped_at) update.shipped_at = new Date().toISOString();
      if (patch.status === 'delivered') update.delivered_at = new Date().toISOString();
    }
  }
  const carrier = patch.carrier !== undefined ? line(patch.carrier, 20) : undefined;
  if (carrier !== undefined) {
    if (carrier && !CARRIERS[carrier]) return { status: 400, body: { error: 'Unknown carrier' } };
    update.carrier = carrier || null;
  }
  if (patch.trackingNumber !== undefined) update.tracking_number = line(patch.trackingNumber, 60) || null;
  if (patch.trackingUrl !== undefined) {
    const url = line(patch.trackingUrl, 500);
    if (url && !safeUrl(url)) return { status: 400, body: { error: 'The tracking link must start with http:// or https://' } };
    update.tracking_url = url || null;
  }
  if (patch.internalNote !== undefined) update.internal_note = String(patch.internalNote ?? '').slice(0, 2000) || null;

  const shipping = ('carrier' in update || 'tracking_number' in update || 'tracking_url' in update);
  const finalCarrier = 'carrier' in update ? update.carrier : order.carrier;
  const finalNumber = 'tracking_number' in update ? update.tracking_number : order.tracking_number;
  if (shipping && finalNumber) {
    update.tracking_url = trackingLink(finalCarrier, finalNumber, 'tracking_url' in update ? update.tracking_url : null);
    notes.push(['tracking', `Tracking saved: ${CARRIERS[finalCarrier]?.name || 'carrier'} ${finalNumber}`]);
  }
  if (update.status === 'shipped' && !finalNumber) notes.push(['status', 'Marked shipped without a tracking number']);
  if (Object.keys(update).length === 0) return { status: 200, body: { order, changed: false } };

  update.updated_at = new Date().toISOString();
  let { data: saved, error } = await supabase.from('orders').update(update).eq('id', orderId).select('*').single();
  if (error && /column|schema cache/i.test(error.message || '')) {
    // The shipping columns are not in the database yet: keep working with the status alone.
    const core = { status: update.status, updated_at: update.updated_at };
    if (!core.status) return { status: 503, body: { error: 'Run orders-fulfillment-migration.sql in your database console to save tracking details.' } };
    ({ data: saved, error } = await supabase.from('orders').update(core).eq('id', orderId).select('*').single());
  }
  if (error) return { status: 500, body: { error: error.message } };
  for (const [type, message] of notes) await logEvent(orderId, type, message, actor);
  if (update.internal_note !== undefined && !notes.length) await logEvent(orderId, 'note', 'Internal note updated', actor);

  let emailed = null;
  if (notify && update.status === 'shipped') emailed = await sendShippedEmail(saved);
  if (emailed) await logEvent(orderId, 'email', emailed.success ? 'Shipping email sent to the customer' : `Shipping email failed: ${emailed.error}`, actor);
  return { status: 200, body: { order: saved, changed: true, emailed: emailed ? emailed.success : null } };
}

export function sendShippedEmail(order) {
  if (!order.customer_email || /\.invalid$/i.test(order.customer_email)) return Promise.resolve({ success: false, error: 'No customer email' });
  const carrier = CARRIERS[order.carrier]?.name;
  const link = order.tracking_url;
  return sendEmail({
    to: order.customer_email,
    subject: `Your Petnic Studio order ${order.order_id} has shipped`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A2E;">
        <h2>Your order is on its way!</h2>
        <p>Order <strong>${escapeHtml(order.order_id)}</strong>: ${escapeHtml(order.product_name)}</p>
        ${order.tracking_number ? `<p>${carrier ? `${escapeHtml(carrier)} tracking` : 'Tracking'} number: <strong>${escapeHtml(order.tracking_number)}</strong></p>` : ''}
        ${link ? `<p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="background:#F97316;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">Track my package</a></p>` : ''}
        <p style="color:#4A4A68;">Questions? Reply to this email or contact info@petnicstudio.com.</p>
      </div>`,
  });
}

// Tells the customer their file can't be used and how to send another.
export function sendNewPhotoEmail(order, sessionId, note) {
  if (!order.customer_email || /\.invalid$/i.test(order.customer_email)) return Promise.resolve({ success: false, error: 'No customer email' });
  return sendEmail({
    to: order.customer_email,
    subject: `We need a new photo for order ${order.order_id}`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A2E;">
        <h2>One more step for your order</h2>
        <p>We looked at the photo you sent for order <strong>${escapeHtml(order.order_id)}</strong> and need a clearer one to make your product.</p>
        ${note ? `<p style="background:#FFF7ED;padding:12px;border-radius:8px;">${escapeHtml(note)}</p>` : ''}
        <p style="margin:24px 0;"><a href="${SITE_URL}/account/orders?session_id=${encodeURIComponent(sessionId)}" style="background:#F97316;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">Upload a new photo</a></p>
        <p style="color:#4A4A68;">Or reply to this email with the photo attached.</p>
      </div>`,
  });
}

// What a customer may see about their own order (found by its private checkout
// reference): progress, tracking and which files still need attention.
export async function customerOrderView(sessionId) {
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders')
    .select('*').eq('payment_session_id', sessionId).maybeSingle();
  // The order row can lag a few seconds behind the payment.
  const { data: files } = await supabase.from('order_uploads')
    .select('id, original_name, review_status, order_id').eq('session_id', sessionId).order('created_at');
  const wantsPhoto = order ? (await resolveDigital([order]))[0].wants_photo : false;
  const usable = (files || []).filter((f) => f.review_status !== 'needs_new');
  return {
    orderNumber: order?.order_id || null,
    status: order?.status || 'paid',
    statusLabel: STATUS_LABELS[order?.status || 'paid'] || order?.status,
    carrier: CARRIERS[order?.carrier]?.name || null,
    trackingNumber: order?.tracking_number || null,
    trackingUrl: order?.tracking_url || null,
    shippedAt: order?.shipped_at || null,
    deliveredAt: order?.delivered_at || null,
    wantsPhoto,
    proofFlow: order ? usesProofFlow(order) : false,
    proofLink: order?.status === 'proof_sent' ? (await waitingProofLink(order.id))?.url || null : null,
    revisionCount: order?.revision_count || 0,
    needsPhoto: wantsPhoto && usable.length === 0,
    files: (files || []).map((f) => ({ id: f.id, name: f.original_name, needsNew: f.review_status === 'needs_new' })),
  };
}
