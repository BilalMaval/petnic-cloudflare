import { getSupabaseAdmin } from '@/lib/supabase';
import { logEvent } from '@/lib/order-uploads';
import {
  sendProofReminderEmail, sendPhotoReminderEmail, sendReviewRequestEmail, sendAdminStaleAlert,
} from '@/lib/proof-emails';

// Scheduled jobs (run every hour): reminders for customers who have not
// answered a proof or sent a photo, a nudge to you after a week of silence,
// and a review request a week after delivery. Nothing is approved, cancelled
// or refunded automatically.

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const BATCH = 40;
const MISSING = /column|schema cache|does not exist/i;
export const PHASE2_SETUP = 'Run proofs-phase2-migration.sql in your database console first.';

// A message with no usable address cannot be sent, so there is nothing to retry.
const done = (r) => r?.success || r?.error === 'No customer email' || r?.error === 'Test order';

export async function runDueJobs({ dryRun = false, now = new Date() } = {}) {
  const supabase = getSupabaseAdmin();
  const result = { dryRun, proofReminders: 0, proofFlagged: 0, photoReminders: 0, photoFlagged: 0, reviewRequests: 0, errors: [] };
  const t = now.getTime();
  const iso = (ms) => new Date(t - ms).toISOString();
  const problem = (where, e) => result.errors.push(`${where}: ${MISSING.test(e?.message || '') ? PHASE2_SETUP : e?.message || 'failed'}`);

  // ---- proofs waiting for the customer: 48h and 96h reminders, flag at 7 days
  try {
    const { data, error } = await supabase.from('order_proofs')
      .select('id, version, token, sent_at, reminder_48_at, reminder_96_at, flagged_at, orders!inner(id, order_id, status, customer_name, customer_email)')
      .eq('status', 'sent').eq('orders.status', 'proof_sent').lt('sent_at', iso(48 * HOUR)).order('sent_at').limit(BATCH);
    if (error) throw error;
    for (const p of data || []) {
      const order = p.orders;
      const age = t - new Date(p.sent_at).getTime();
      if (age >= 7 * DAY) {
        if (p.flagged_at) continue;
        result.proofFlagged += 1;
        if (dryRun) continue;
        await supabase.from('order_proofs').update({ flagged_at: now.toISOString() }).eq('id', p.id);
        await logEvent(order.id, 'attention', 'No answer to the proof for 7 days: needs your attention (nothing was approved or cancelled)', 'system');
        const sent = await sendAdminStaleAlert(order, { kind: 'proof', days: 7 });
        if (!sent.success && sent.error !== 'Test order') result.errors.push(`proof alert for ${order.order_id}: ${sent.error}`);
      } else if (age >= 96 * HOUR && !p.reminder_96_at) {
        result.proofReminders += 1;
        if (dryRun) continue;
        const sent = await sendProofReminderEmail(order, { token: p.token, version: p.version, step: 96 });
        if (done(sent)) {
          await supabase.from('order_proofs').update({ reminder_96_at: now.toISOString(), reminder_48_at: p.reminder_48_at || now.toISOString() }).eq('id', p.id);
          await logEvent(order.id, 'email', sent.success ? 'Sent the 96-hour proof reminder' : 'The 96-hour proof reminder could not be sent (no customer email)', 'system');
        } else result.errors.push(`96h reminder for ${order.order_id}: ${sent.error}`);
      } else if (age >= 48 * HOUR && !p.reminder_48_at) {
        result.proofReminders += 1;
        if (dryRun) continue;
        const sent = await sendProofReminderEmail(order, { token: p.token, version: p.version, step: 48 });
        if (done(sent)) {
          await supabase.from('order_proofs').update({ reminder_48_at: now.toISOString() }).eq('id', p.id);
          await logEvent(order.id, 'email', sent.success ? 'Sent the 48-hour proof reminder' : 'The 48-hour proof reminder could not be sent (no customer email)', 'system');
        } else result.errors.push(`48h reminder for ${order.order_id}: ${sent.error}`);
      }
    }
  } catch (e) { problem('proof reminders', e); }

  // ---- orders waiting for the customer's photo: reminder at 3 days, flag at 7
  try {
    const { data, error } = await supabase.from('orders')
      .select('id, order_id, status, customer_name, customer_email, payment_session_id, created_at, photo_reminder_at, photo_flagged_at')
      .eq('status', 'photo_reupload_requested').limit(BATCH);
    if (error) throw error;
    for (const order of data || []) {
      // When the wait began: the last time the order entered this status.
      const { data: ev } = await supabase.from('order_events').select('created_at').eq('order_id', order.id).eq('type', 'status').ilike('message', 'Waiting for the customer%').order('created_at', { ascending: false }).limit(1);
      const since = new Date(ev?.[0]?.created_at || order.created_at).getTime();
      const age = t - since;
      const after = (stamp) => !stamp || new Date(stamp).getTime() < since; // not yet done for this wait
      if (age >= 7 * DAY) {
        if (!after(order.photo_flagged_at)) continue;
        result.photoFlagged += 1;
        if (dryRun) continue;
        await supabase.from('orders').update({ photo_flagged_at: now.toISOString() }).eq('id', order.id);
        await logEvent(order.id, 'attention', 'No photo from the customer for 7 days: needs your attention (nothing was cancelled or refunded)', 'system');
        const sent = await sendAdminStaleAlert(order, { kind: 'photo', days: 7 });
        if (!sent.success && sent.error !== 'Test order') result.errors.push(`photo alert for ${order.order_id}: ${sent.error}`);
      } else if (age >= 3 * DAY && after(order.photo_reminder_at)) {
        result.photoReminders += 1;
        if (dryRun || !order.payment_session_id) continue;
        const sent = await sendPhotoReminderEmail(order, order.payment_session_id);
        if (done(sent)) {
          await supabase.from('orders').update({ photo_reminder_at: now.toISOString() }).eq('id', order.id);
          await logEvent(order.id, 'email', sent.success ? 'Sent a reminder to upload the photo' : 'The photo reminder could not be sent (no customer email)', 'system');
        } else result.errors.push(`photo reminder for ${order.order_id}: ${sent.error}`);
      }
    }
  } catch (e) { problem('photo reminders', e); }

  // ---- review request 7 days after delivery (orders delivered in the last 60 days)
  try {
    const { data, error } = await supabase.from('orders')
      .select('id, order_id, customer_name, customer_email, product_slug, items, delivered_at')
      .eq('status', 'delivered').is('review_request_sent_at', null)
      .lt('delivered_at', iso(7 * DAY)).gt('delivered_at', iso(60 * DAY)).order('delivered_at').limit(BATCH);
    if (error) throw error;
    for (const order of data || []) {
      result.reviewRequests += 1;
      if (dryRun) continue;
      const slug = order.product_slug || order.items?.find((i) => i.product_slug)?.product_slug || null;
      const sent = await sendReviewRequestEmail(order, slug);
      if (done(sent)) {
        await supabase.from('orders').update({ review_request_sent_at: now.toISOString() }).eq('id', order.id);
        await logEvent(order.id, 'email', sent.success ? 'Sent the review request' : 'The review request could not be sent (no customer email)', 'system');
      } else result.errors.push(`review request for ${order.order_id}: ${sent.error}`);
    }
  } catch (e) { problem('review requests', e); }

  return result;
}
