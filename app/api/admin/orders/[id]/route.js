import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { isUuid } from '@/lib/coupons';
import { listOrderFiles, logEvent, isMissingTable } from '@/lib/order-uploads';
import { updateOrder, sendNewPhotoEmail, resolveDigital } from '@/lib/fulfillment';
import { refreshFromProvider } from '@/lib/order-provider';
import { onPhotoReviewed } from '@/lib/proofs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const providerOf = (sid) => (sid?.startsWith('pp_') ? 'PayPal' : sid?.startsWith('free_') ? 'Free order' : sid ? 'Stripe' : null);

// Everything the admin needs to check and fulfil one order.
export async function GET(request, { params }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid order id' }, { status: 400 });

  const supabase = getSupabaseAdmin();
  const { data: found } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
  if (!found) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const [order] = await resolveDigital([found]);

  const { data: tx } = order.payment_session_id
    ? await supabase.from('payment_transactions').select('session_id, amount, payment_status, user_email, metadata, created_at, updated_at').eq('session_id', order.payment_session_id).maybeSingle()
    : { data: null };
  const files = await listOrderFiles(id);
  const events = await supabase.from('order_events').select('id, type, message, actor, created_at').eq('order_id', id).order('created_at', { ascending: false });
  const items = order.items || [];
  const physical = !order.is_digital;
  const wantsPhoto = order.wants_photo;

  const money = Number(order.total) === Number(tx?.amount);
  const address = order.shipping_address;
  const checks = [
    { key: 'payment', ok: tx?.payment_status === 'paid', label: tx ? `Payment ${tx.payment_status} (${providerOf(order.payment_session_id)})` : 'No payment record found' },
    { key: 'amount', ok: !!tx && money, label: tx ? (money ? `Amount matches the payment ($${Number(tx.amount).toFixed(2)})` : `Order total $${Number(order.total).toFixed(2)} differs from payment $${Number(tx.amount).toFixed(2)}`) : 'Amount could not be checked' },
    { key: 'email', ok: !!order.customer_email, label: order.customer_email ? 'Customer email on file' : 'No customer email' },
    ...(physical ? [{ key: 'address', ok: !!address?.line1, label: address?.line1 ? 'Shipping address on file' : 'No shipping address yet' }] : []),
    ...(wantsPhoto ? [{ key: 'photo', ok: files.some((f) => f.review_status !== 'needs_new'), label: files.length ? (files.some((f) => f.review_status === 'approved') ? 'Customer file approved' : 'Customer file received, waiting for your check') : 'No customer file yet' }] : []),
  ];

  return NextResponse.json({
    order,
    files,
    events: events.error && isMissingTable(events.error) ? [] : events.data || [],
    checks,
    payment: tx ? {
      provider: providerOf(order.payment_session_id),
      reference: order.payment_session_id,
      status: tx.payment_status,
      amount: tx.amount,
      coupon: tx.metadata?.coupon ? { code: tx.metadata.coupon.code, discount: tx.metadata.coupon.discount } : null,
      paypal: tx.metadata?.paypal ? { capture: tx.metadata.paypal.capture_id, payerEmail: tx.metadata.paypal.payer_email, fee: tx.metadata.paypal.fee, net: tx.metadata.paypal.net } : null,
      paidAt: tx.updated_at,
    } : null,
  });
}

// Changes status, tracking, notes, and checks customer files.
export async function PATCH(request, { params }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const actor = admin.email || 'admin';
  try {
    if (body.action === 'refresh_provider') {
      const result = await refreshFromProvider(id, { actor });
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body.action === 'review_file') {
      if (!isUuid(id) || !isUuid(body.fileId) || !['approved', 'needs_new', 'pending'].includes(body.review)) {
        return NextResponse.json({ error: 'File and decision are required' }, { status: 400 });
      }
      const supabase = getSupabaseAdmin();
      const note = String(body.note || '').trim().slice(0, 500) || null;
      const { data: file, error } = await supabase.from('order_uploads')
        .update({ review_status: body.review, admin_note: body.review === 'needs_new' ? note : null })
        .eq('id', body.fileId).eq('order_id', id).select('id, original_name, session_id').maybeSingle();
      if (error) throw error;
      if (!file) return NextResponse.json({ error: 'File not found on this order' }, { status: 404 });
      const label = { approved: 'approved', needs_new: 'marked as needing a new photo', pending: 'marked as not checked yet' }[body.review];
      await logEvent(id, 'file', `File "${file.original_name}" ${label}${note && body.review === 'needs_new' ? `: ${note}` : ''}`, actor);
      let emailed = null;
      if (body.review === 'needs_new' && body.notify) {
        const { data: order } = await supabase.from('orders').select('*').eq('id', id).single();
        const sent = await sendNewPhotoEmail(order, file.session_id || order.payment_session_id, note);
        emailed = sent.success;
        await logEvent(id, 'email', sent.success ? 'Asked the customer for a new photo' : `Photo request email failed: ${sent.error}`, actor);
      }
      const flow = body.review === 'pending' ? { moved: null } : await onPhotoReviewed({ orderId: id, review: body.review, actor });
      return NextResponse.json({ success: true, emailed, moved: flow.moved });
    }
    const result = await updateOrder(id, {
      status: body.status, carrier: body.carrier, trackingNumber: body.trackingNumber,
      trackingUrl: body.trackingUrl, internalNote: body.internalNote,
    }, { actor, notify: !!body.notify });
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('admin order update failed:', e);
    return NextResponse.json({ error: 'The update failed. Please try again.' }, { status: 500 });
  }
}
