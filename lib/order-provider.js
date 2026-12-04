import { getSupabaseAdmin } from '@/lib/supabase';
import { logEvent } from '@/lib/order-uploads';
import { stripeClient, stripeSessionDetails } from '@/lib/stripe';
import { getPayPalOrder } from '@/lib/paypal';

// Re-reads the buyer's name and shipping address from the payment provider and
// saves them on the order. Repairs orders paid before addresses were saved.
// Returns { status, body }. Dependencies can be replaced in tests.
export async function refreshFromProvider(orderId, { stripe = stripeClient, paypalOrder = getPayPalOrder, actor = 'admin' } = {}) {
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders').select('id, payment_session_id, customer_name, shipping_address').eq('id', orderId).maybeSingle();
  if (!order) return { status: 404, body: { error: 'Order not found' } };
  const sid = order.payment_session_id || '';
  if (!sid || sid.startsWith('free_')) return { status: 400, body: { error: 'This order has no payment provider to read from' } };

  let name = null;
  let shipping = null;
  try {
    if (sid.startsWith('pp_')) {
      const paypal = await paypalOrder(sid.slice(3));
      const unit = paypal.purchase_units?.[0];
      const a = unit?.shipping?.address;
      name = unit?.shipping?.name?.full_name || [paypal.payer?.name?.given_name, paypal.payer?.name?.surname].filter(Boolean).join(' ') || null;
      if (a) shipping = { name, line1: a.address_line_1 || null, line2: a.address_line_2 || null, city: a.admin_area_2 || null, state: a.admin_area_1 || null, postal_code: a.postal_code || null, country: a.country_code || null };
    } else {
      ({ name, shipping } = stripeSessionDetails(await stripe.checkout.sessions.retrieve(sid)));
    }
  } catch (e) {
    console.error('provider lookup failed:', e?.message);
    return { status: 502, body: { error: 'Could not read the details from the payment provider' } };
  }
  if (!name && !shipping) return { status: 200, body: { updated: false, message: 'The payment provider has no name or address for this order' } };

  const update = { updated_at: new Date().toISOString() };
  if (name) update.customer_name = name;
  if (shipping) update.shipping_address = shipping;
  const { data, error } = await supabase.from('orders').update(update).eq('id', orderId).select('customer_name, shipping_address').single();
  if (error) return { status: 500, body: { error: error.message } };
  await logEvent(orderId, 'details', 'Name and shipping address read from the payment provider', actor);
  return { status: 200, body: { updated: true, ...data } };
}
