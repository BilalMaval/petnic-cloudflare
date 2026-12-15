import { sendEmail, escapeHtml } from '@/lib/email';

// Emails for the photo check and proof approval steps. Warm in tone: many of
// these orders are memorial pieces for a pet the customer has lost.

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.petnicstudio.com';
const ADMIN_ALERT = ['info@petnicstudio.com'];

const usable = (order) => !!order?.customer_email && !/\.invalid$/i.test(order.customer_email);
const noEmail = () => Promise.resolve({ success: false, error: 'No customer email' });
const firstName = (order) => escapeHtml(String(order?.customer_name || '').trim().split(/\s+/)[0] || 'there');

const shell = (body) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #1A1A2E; line-height: 1.55;">
    ${body}
    <p style="color:#4A4A68;margin-top:28px;">Questions? Just reply to this email or write to info@petnicstudio.com.</p>
    <p style="color:#4A4A68;">With care,<br>The Petnic Studio team</p>
  </div>`;

const button = (href, text) => `<p style="margin:24px 0;"><a href="${escapeHtml(href)}" style="background:#F97316;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold;display:inline-block;">${escapeHtml(text)}</a></p>`;

export const proofUrl = (token) => `${SITE_URL}/proof/${encodeURIComponent(token)}`;

// "Photo approved": the artist starts.
export function sendPhotoApprovedEmail(order) {
  if (!usable(order)) return noEmail();
  return sendEmail({
    to: order.customer_email,
    subject: `Your artist has started on order ${order.order_id}`,
    htmlContent: shell(`
      <h2>Your artist has started</h2>
      <p>Hi ${firstName(order)}, thank you for the photo. It looks great and we have started on your artwork for order <strong>${escapeHtml(order.order_id)}</strong>.</p>
      <p>We will email you a proof to look at, usually within 2&ndash;3 business days. <strong>Nothing is printed until you approve it.</strong></p>`),
  });
}

// A proof is ready for the customer to review.
export function sendProofEmail(order, { version, token, note, options }) {
  if (!usable(order)) return noEmail();
  return sendEmail({
    to: order.customer_email,
    subject: `Your proof is ready for order ${order.order_id}`,
    htmlContent: shell(`
      <h2>Your proof is ready</h2>
      <p>Hi ${firstName(order)}, the artwork for order <strong>${escapeHtml(order.order_id)}</strong> is ready for you to look at${version > 1 ? ` (version ${version})` : ''}${options > 1 ? `. We made ${options} options for you to choose from` : ''}.</p>
      ${note ? `<p style="background:#FFF7ED;padding:12px;border-radius:8px;">${escapeHtml(note)}</p>` : ''}
      ${button(proofUrl(token), 'Review my proof')}
      <p>Please check the spelling, your pet's name and the colors. You can approve it, or ask for changes (two rounds of changes are included). <strong>Nothing is printed until you approve it.</strong></p>`),
  });
}

// The customer asked for changes.
export function sendChangesReceivedEmail(order) {
  if (!usable(order)) return noEmail();
  return sendEmail({
    to: order.customer_email,
    subject: `We got your notes for order ${order.order_id}`,
    htmlContent: shell(`
      <h2>Thank you, we got your notes</h2>
      <p>Hi ${firstName(order)}, we have your changes for order <strong>${escapeHtml(order.order_id)}</strong>. Your new version will be ready within 24&ndash;48 hours and we will email you as soon as it is.</p>`),
  });
}

// The customer approved the artwork.
export function sendApprovedEmail(order) {
  if (!usable(order)) return noEmail();
  return sendEmail({
    to: order.customer_email,
    subject: `Approved! Order ${order.order_id} is going to production`,
    htmlContent: shell(`
      <h2>Thank you, your order is going to production</h2>
      <p>Hi ${firstName(order)}, we have your approval for order <strong>${escapeHtml(order.order_id)}</strong>. Your item is now being made and usually ships within 5&ndash;7 business days.</p>
      <p>We will email you the tracking details as soon as it ships.</p>`),
  });
}

// Alerts to the shop owner. Reserved test addresses never trigger real mail.
const isTest = (order) => /\.invalid$/i.test(order?.customer_email || '');

export function sendAdminChangesAlert(order, { version, notes }) {
  if (isTest(order)) return Promise.resolve({ success: false, error: 'Test order' });
  return sendEmail({
    to: ADMIN_ALERT,
    subject: `Changes requested: order ${order.order_id} (v${version})`,
    htmlContent: shell(`
      <h2>A customer asked for changes</h2>
      <p>Order <strong>${escapeHtml(order.order_id)}</strong>, proof version ${version}, from ${escapeHtml(order.customer_name || order.customer_email || 'a customer')}:</p>
      <blockquote style="border-left:3px solid #F97316;margin:12px 0;padding:6px 14px;background:#FFF7ED;white-space:pre-wrap;">${escapeHtml(notes)}</blockquote>
      ${button(`${SITE_URL}/admin`, 'Open the admin')}`),
  });
}

export function sendAdminApprovedAlert(order, { version }) {
  if (isTest(order)) return Promise.resolve({ success: false, error: 'Test order' });
  return sendEmail({
    to: ADMIN_ALERT,
    subject: `Proof approved: order ${order.order_id} (v${version})`,
    htmlContent: shell(`
      <h2>A customer approved their proof</h2>
      <p>Order <strong>${escapeHtml(order.order_id)}</strong>, proof version ${version}, was approved by ${escapeHtml(order.customer_name || order.customer_email || 'the customer')}. It is ready for production.</p>
      ${button(`${SITE_URL}/admin`, 'Open the admin')}`),
  });
}

// ---- phase 2: reminders and review requests ---------------------------------

// A proof has been waiting for the customer for 2 or 4 days.
export function sendProofReminderEmail(order, { token, version, step }) {
  if (!usable(order)) return noEmail();
  const second = step === 96;
  return sendEmail({
    to: order.customer_email,
    subject: second ? `Still waiting for your OK on order ${order.order_id}` : `A friendly reminder about your proof (order ${order.order_id})`,
    htmlContent: shell(`
      <h2>${second ? 'We would love to get your artwork going' : 'Your proof is waiting for you'}</h2>
      <p>Hi ${firstName(order)}, the proof for order <strong>${escapeHtml(order.order_id)}</strong>${version > 1 ? ` (version ${version})` : ''} is ready whenever you are. Take your time: nothing is printed until you approve it.</p>
      ${button(proofUrl(token), 'Review my proof')}
      <p>${second ? 'If something is not quite right, just tell us what to change on the proof page, or reply to this email and we will help.' : 'You can approve it or ask for changes, whichever you prefer.'}</p>`),
  });
}

// An order has been waiting for the customer's photo for 3 days.
export function sendPhotoReminderEmail(order, sessionId) {
  if (!usable(order)) return noEmail();
  return sendEmail({
    to: order.customer_email,
    subject: `We still need your photo for order ${order.order_id}`,
    htmlContent: shell(`
      <h2>Your artist is ready when you are</h2>
      <p>Hi ${firstName(order)}, we are still waiting for a clear photo to start your order <strong>${escapeHtml(order.order_id)}</strong>.</p>
      ${button(`${SITE_URL}/account/orders?session_id=${encodeURIComponent(sessionId)}`, 'Upload my photo')}
      <p>A well-lit photo where your pet's face is clear and in focus works best. You can also reply to this email with the photo attached.</p>`),
  });
}

// A week after delivery: ask for a review.
export function sendReviewRequestEmail(order, slug) {
  if (!usable(order)) return noEmail();
  const url = slug ? `${SITE_URL}/product/${encodeURIComponent(slug)}#reviews` : `${SITE_URL}/shop`;
  return sendEmail({
    to: order.customer_email,
    subject: 'How is your Petnic Studio order?',
    htmlContent: shell(`
      <h2>We hope you love it</h2>
      <p>Hi ${firstName(order)}, your order <strong>${escapeHtml(order.order_id)}</strong> should have reached you by now. If you have a minute, a short review helps other pet lovers and means a lot to our small team.</p>
      ${button(url, 'Leave a review')}
      <p>If anything is not right, please reply to this email first and we will make it right.</p>`),
  });
}

// An order has been waiting on the customer for a week.
export function sendAdminStaleAlert(order, { kind, days }) {
  if (isTest(order)) return Promise.resolve({ success: false, error: 'Test order' });
  const what = kind === 'proof' ? 'has not answered their proof' : 'has not sent their photo';
  return sendEmail({
    to: ADMIN_ALERT,
    subject: `No reply for ${days} days: order ${order.order_id}`,
    htmlContent: shell(`
      <h2>An order needs your attention</h2>
      <p>${escapeHtml(order.customer_name || order.customer_email || 'The customer')} ${what} for order <strong>${escapeHtml(order.order_id)}</strong> in ${days} days, even after reminders. Nothing was approved or cancelled automatically.</p>
      ${button(`${SITE_URL}/admin`, 'Open the admin')}`),
  });
}
