import { createHash, randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isMissingTable, isUuid } from '@/lib/coupons';
import { imageSize } from '@/lib/image-size';

// Server-only logic for files customers send with an order (pet photos,
// artwork). Files live in a PRIVATE bucket and go straight from the browser to
// storage with a one-time upload link, so they never pass through the Worker.
// Every file is checked after upload: its real content must be a photo or PDF.

export const BUCKET = 'order-uploads';
export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_PER_ITEM = 5;
export const MAX_PER_ORDER = 10;
const MAX_STARTS_PER_DAY = 40;
const UNUSED_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
export const SETUP_MESSAGE = 'Run orders-fulfillment-migration.sql in your database console first.';
export { isMissingTable };

const sha = (s) => createHash('sha256').update(s).digest('hex');
const safeName = (name) => String(name || 'file').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';

// Identifies the real file type from its first bytes (the browser's claim is ignored).
export function sniffFile(bytes) {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { mime: 'image/png', ext: 'png' };
  const ascii = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.length >= 5 && ascii(0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(ascii(8, 12))) return { mime: 'image/heic', ext: 'heic' };
  return null;
}

// Step 1: validate the claim and hand the browser a one-time upload link.
export async function startUpload({ name, size, ip, sessionId, productId }) {
  const fail = (error, status = 400) => ({ status, body: { error } });
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes < 1) return fail('The file is empty');
  if (bytes > MAX_BYTES) return fail('Files can be up to 15 MB');
  if (!/\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(String(name || ''))) return fail('Please upload a JPG, PNG, WebP, HEIC or PDF file');

  const supabase = getSupabaseAdmin();
  const ipHash = sha(`${process.env.SUPABASE_SERVICE_ROLE_KEY || ''}:${ip}`);

  let boundSession = null;
  if (sessionId) {
    // Adding files to an order that is already paid.
    const { data: tx } = await supabase.from('payment_transactions').select('payment_status').eq('session_id', String(sessionId).slice(0, 255)).maybeSingle();
    if (!tx || tx.payment_status !== 'paid') return fail('Order not found', 404);
    boundSession = String(sessionId).slice(0, 255);
    const { count } = await supabase.from('order_uploads').select('id', { count: 'exact', head: true }).eq('session_id', boundSession);
    if ((count || 0) >= MAX_PER_ORDER) return fail(`An order can have up to ${MAX_PER_ORDER} files`);
  } else {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await supabase.from('order_uploads').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since);
    if (error) {
      if (isMissingTable(error)) return fail('Uploads are not available yet', 503);
      throw error;
    }
    if ((count || 0) >= MAX_STARTS_PER_DAY) return fail('Too many uploads today. Please try again tomorrow.', 429);
  }

  const id = randomUUID();
  const path = `${boundSession ? 'orders' : 'incoming'}/${id}/${safeName(name)}`;
  const { error: insertError } = await supabase.from('order_uploads').insert({
    id, storage_path: path, original_name: safeName(name), size_bytes: bytes, ip_hash: ipHash,
    session_id: boundSession, product_id: isUuid(productId) ? productId : null,
  });
  if (insertError) {
    if (isMissingTable(insertError)) return fail('Uploads are not available yet', 503);
    throw insertError;
  }
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) {
    await supabase.from('order_uploads').delete().eq('id', id);
    throw error;
  }
  return { status: 200, body: { id, path, token: data.token } };
}

async function discard(supabase, row) {
  await supabase.storage.from(BUCKET).remove([row.storage_path]);
  await supabase.from('order_uploads').delete().eq('id', row.id);
}

// Step 2: the browser says it finished. Check what actually arrived.
export async function completeUpload(id) {
  if (!isUuid(id)) return { status: 400, body: { error: 'Invalid upload' } };
  const supabase = getSupabaseAdmin();
  const { data: row } = await supabase.from('order_uploads').select('*').eq('id', id).maybeSingle();
  if (!row || row.status !== 'pending') return { status: 404, body: { error: 'Upload not found' } };

  const { data: link, error } = await supabase.storage.from(BUCKET).createSignedUrl(row.storage_path, 60);
  const bad = async (message) => { await discard(supabase, row); return { status: 400, body: { error: message } }; };
  if (error || !link) return bad('The file did not arrive. Please try again.');

  let head;
  try {
    head = await fetch(link.signedUrl, { headers: { Range: 'bytes=0-262143' } });
  } catch {
    return bad('The file could not be checked. Please try again.');
  }
  if (!head.ok) return bad('The file did not arrive. Please try again.');
  const total = Number((head.headers.get('content-range') || '').split('/')[1]) || Number(head.headers.get('content-length')) || 0;
  const headBytes = new Uint8Array(await head.arrayBuffer());
  const kind = sniffFile(headBytes);
  if (!kind) return bad('This file is not a photo or PDF we can use. Please upload a JPG, PNG, WebP, HEIC or PDF.');
  if (total > MAX_BYTES) return bad('Files can be up to 15 MB');

  const patch = { status: 'ready', mime_type: kind.mime, size_bytes: total || row.size_bytes };
  const dims = imageSize(headBytes);
  const withDims = dims ? { ...patch, width: dims.width, height: dims.height } : patch;
  if (row.session_id) {
    // Added to an order that exists: attach straight away.
    const { data: order } = await supabase.from('orders').select('id, order_id, status').eq('payment_session_id', row.session_id).maybeSingle();
    const extra = order ? { status: 'attached', order_id: order.id, attached_at: new Date().toISOString() } : { status: 'ready' };
    let { error: updateError } = await supabase.from('order_uploads').update({ ...withDims, ...extra }).eq('id', id);
    // The width/height columns come with proofs-migration.sql: keep working without them.
    if (updateError && /column|schema cache/i.test(updateError.message || '')) ({ error: updateError } = await supabase.from('order_uploads').update({ ...patch, ...extra }).eq('id', id));
    if (updateError) throw updateError;
    if (order) {
      await logEvent(order.id, 'file', `Customer added a file: ${row.original_name}`, 'customer');
      // A new photo arrived while we were waiting for one: back to the photo check.
      if (order.status === 'photo_reupload_requested') {
        const { data: moved } = await supabase.from('orders').update({ status: 'photo_review', updated_at: new Date().toISOString() }).eq('id', order.id).eq('status', 'photo_reupload_requested').select('id').maybeSingle();
        if (moved) await logEvent(order.id, 'status', 'Customer sent a photo: waiting for your photo check', 'system');
      }
    }
    return { status: 200, body: { id, name: row.original_name, mime: kind.mime, attached: !!order } };
  }
  let { error: updateError } = await supabase.from('order_uploads').update(withDims).eq('id', id);
  if (updateError && /column|schema cache/i.test(updateError.message || '')) ({ error: updateError } = await supabase.from('order_uploads').update(patch).eq('id', id));
  if (updateError) throw updateError;
  return { status: 200, body: { id, name: row.original_name, mime: kind.mime } };
}

// A customer removes a file that is not part of an order yet.
export async function removeUpload(id) {
  if (!isUuid(id)) return { status: 400, body: { error: 'Invalid upload' } };
  const supabase = getSupabaseAdmin();
  const { data: row } = await supabase.from('order_uploads').select('*').eq('id', id).maybeSingle();
  if (!row || row.status === 'attached' || row.session_id) return { status: 404, body: { error: 'Upload not found' } };
  await discard(supabase, row);
  return { status: 200, body: { success: true } };
}

// Checkout: every file id sent with a cart line must be a checked, unused file.
// Returns uploads per line: [[{ id, name }], ...] in the same order as the items.
export async function resolveCartUploads(cartItems) {
  const perItem = (cartItems || []).map((i) => (Array.isArray(i?.upload_ids) ? i.upload_ids.filter(Boolean) : []));
  const all = perItem.flat();
  if (all.length === 0) return { ok: true, uploads: perItem.map(() => []) };
  if (new Set(all).size !== all.length) return { ok: false, error: 'A file was used twice. Please upload it again.' };
  if (perItem.some((ids) => ids.length > MAX_PER_ITEM)) return { ok: false, error: `Up to ${MAX_PER_ITEM} files per item` };
  if (!all.every(isUuid)) return { ok: false, error: 'One of your files is not valid. Please upload it again.' };

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('order_uploads').select('id, original_name, status, session_id, created_at').in('id', all);
  if (error) {
    if (isMissingTable(error)) return { ok: false, error: 'File uploads are not available yet' };
    throw error;
  }
  const byId = new Map((data || []).map((r) => [r.id, r]));
  const now = Date.now();
  for (const id of all) {
    const r = byId.get(id);
    if (!r || r.status !== 'ready' || r.session_id || now - new Date(r.created_at).getTime() > UNUSED_AFTER_MS) {
      return { ok: false, error: 'One of your files expired or was not received. Please upload it again.' };
    }
  }
  return { ok: true, uploads: perItem.map((ids) => ids.map((id) => ({ id, name: byId.get(id).original_name }))) };
}

// Ties the checked files to the paid order. Safe to run twice.
export async function attachUploads({ sessionId, orderId, items }) {
  const ids = (items || []).flatMap((i) => (i.uploads || []).map((u) => u.id)).filter(isUuid);
  const supabase = getSupabaseAdmin();
  const attached = new Date().toISOString();
  if (ids.length) {
    await supabase.from('order_uploads').update({ status: 'attached', session_id: sessionId, order_id: orderId, attached_at: attached }).in('id', ids);
  }
  // Files added after payment but before the order row existed.
  await supabase.from('order_uploads').update({ status: 'attached', order_id: orderId, attached_at: attached }).eq('session_id', sessionId).is('order_id', null).eq('status', 'ready');
  return ids.length;
}

// Admin: the order's files with short-lived viewing links.
export async function listOrderFiles(orderId) {
  const supabase = getSupabaseAdmin();
  const cols = 'id, original_name, mime_type, size_bytes, review_status, admin_note, created_at, storage_path, product_id';
  let { data, error } = await supabase.from('order_uploads').select(`${cols}, width, height`).eq('order_id', orderId).order('created_at');
  if (error && /column|schema cache/i.test(error.message || '')) ({ data, error } = await supabase.from('order_uploads').select(cols).eq('order_id', orderId).order('created_at'));
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return Promise.all((data || []).map(async (f) => {
    const [view, download] = await Promise.all([
      supabase.storage.from(BUCKET).createSignedUrl(f.storage_path, 600),
      supabase.storage.from(BUCKET).createSignedUrl(f.storage_path, 600, { download: f.original_name }),
    ]);
    const { storage_path, ...rest } = f;
    return { ...rest, viewUrl: view.data?.signedUrl || null, downloadUrl: download.data?.signedUrl || null };
  }));
}

// Throws away files nobody used (abandoned carts). Called now and then.
export async function sweepUnusedUploads() {
  try {
    const supabase = getSupabaseAdmin();
    const cutoff = new Date(Date.now() - UNUSED_AFTER_MS).toISOString();
    const { data } = await supabase.from('order_uploads').select('id, storage_path').neq('status', 'attached').is('session_id', null).lt('created_at', cutoff).limit(20);
    for (const row of data || []) await discard(supabase, row);
  } catch (e) {
    console.error('upload sweep failed:', e?.message);
  }
}

// Order history line. Never throws: history must not break an order.
export async function logEvent(orderId, type, message, actor = 'system') {
  try {
    await getSupabaseAdmin().from('order_events').insert({ order_id: orderId, type, message: String(message).slice(0, 500), actor });
  } catch (e) {
    console.error('order event failed:', e?.message);
  }
}
