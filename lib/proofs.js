import { randomBytes, randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase';
import { isUuid, isMissingTable } from '@/lib/coupons';
import { logEvent, sniffFile } from '@/lib/order-uploads';
import { FREE_REVISIONS, STATUS_LABELS, usesProofFlow } from '@/lib/order-statuses';
import { imageSize } from '@/lib/image-size';
import {
  sendPhotoApprovedEmail, sendProofEmail, sendChangesReceivedEmail, sendApprovedEmail,
  sendAdminChangesAlert, sendAdminApprovedAlert, proofUrl,
} from '@/lib/proof-emails';

// Photo check, artwork proofs and the customer's decision.
//
// Files live in the private "order-proofs" bucket: the customer only ever
// receives a watermarked low-resolution preview; the clean file is for the
// printer and is only reachable by the admin.

export const PROOF_BUCKET = 'order-proofs';
export const MAX_PROOF_FILES = 3;
export const MAX_PROOF_BYTES = 25 * 1024 * 1024;
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;
const MAX_PREVIEW_SIDE = 1280;
const SETUP = 'Run proofs-migration.sql in your database console first.';
const FINISHED = ['shipped', 'delivered', 'cancelled', 'refunded'];
const note = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ').trim().slice(0, max);

const fail = (error, status = 400) => ({ status, body: { error } });

// ---- status changes ------------------------------------------------------

// Moves an order to a new status and writes the history line. Only acts when
// the order is currently in one of `from` (so two actions cannot cross).
async function moveOrder(orderId, to, { from, message, actor = 'system', extra = {} }) {
  const supabase = getSupabaseAdmin();
  let q = supabase.from('orders').update({ status: to, updated_at: new Date().toISOString(), ...extra }).eq('id', orderId);
  if (from) q = q.in('status', from);
  const { data, error } = await q.select('*').maybeSingle();
  if (error) throw error;
  if (data) await logEvent(orderId, 'status', message || `Status changed to ${STATUS_LABELS[to]}`, actor);
  return data;
}

// A paid order that needs a photo and a proof starts at the photo check.
export async function startProofFlow(order, uploadCount) {
  if (!usesProofFlow(order)) return null;
  const to = uploadCount > 0 ? 'photo_review' : 'photo_reupload_requested';
  return moveOrder(order.id, to, { from: ['paid'], message: uploadCount > 0 ? 'Photo received: waiting for your photo check' : 'Waiting for the customer to send a photo' });
}

// The admin checked a customer file.
export async function onPhotoReviewed({ orderId, review, actor }) {
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order || !usesProofFlow(order)) return { moved: null };
  if (review === 'approved') {
    const moved = await moveOrder(orderId, 'art_in_progress', { from: ['photo_review', 'photo_reupload_requested'], message: 'Photo approved: artwork can start', actor });
    if (moved) {
      const sent = await sendPhotoApprovedEmail(moved);
      await logEvent(orderId, 'email', sent.success ? 'Told the customer their artist has started' : `"Artist has started" email failed: ${sent.error}`, actor);
    }
    return { moved: moved ? 'art_in_progress' : null };
  }
  if (review === 'needs_new') {
    const moved = await moveOrder(orderId, 'photo_reupload_requested', { from: ['paid', 'photo_review', 'art_in_progress'], message: 'Waiting for the customer to send a new photo', actor });
    return { moved: moved ? 'photo_reupload_requested' : null };
  }
  return { moved: null };
}

// ---- images --------------------------------------------------------------
// The watermarked preview is made in the admin's browser (see ProofsPanel) and
// checked here: it must be a small JPEG, so a clean full-size file can never be
// stored as the customer's copy by mistake.

const signed = async (supabase, path, seconds, opts) => {
  const { data } = await supabase.storage.from(PROOF_BUCKET).createSignedUrl(path, seconds, opts);
  return data?.signedUrl || null;
};

// ---- admin: upload, list, send ------------------------------------------

// `files`: [{ name, bytes, preview }] (Uint8Arrays). Creates the next version as a draft.
export async function createProofDraft(orderId, files, message, actor) {
  if (!isUuid(orderId)) return fail('Invalid order id');
  if (!files.length) return fail('Choose at least one image');
  if (files.length > MAX_PROOF_FILES) return fail(`Up to ${MAX_PROOF_FILES} options per proof`);
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders').select('id, status').eq('id', orderId).maybeSingle();
  if (!order) return fail('Order not found', 404);
  if (FINISHED.includes(order.status)) return fail(`This order is ${STATUS_LABELS[order.status].toLowerCase()}`);

  const prepared = [];
  for (const f of files) {
    const kind = sniffFile(f.bytes);
    if (!kind || !['image/jpeg', 'image/png', 'image/webp'].includes(kind.mime)) return fail(`"${f.name}" must be a JPG, PNG or WebP image`);
    if (f.bytes.length > MAX_PROOF_BYTES) return fail(`"${f.name}" is over 25 MB`);
    const previewKind = f.preview ? sniffFile(f.preview) : null;
    if (!previewKind || previewKind.mime !== 'image/jpeg') return fail(`The watermarked preview for "${f.name}" is missing. Please reload the admin page and try again.`);
    const size = imageSize(f.preview.subarray(0, 262144));
    if (f.preview.length > MAX_PREVIEW_BYTES || !size || Math.max(size.width, size.height) > MAX_PREVIEW_SIDE) return fail(`The preview for "${f.name}" is too large. Please reload the admin page and try again.`);
    prepared.push({ ...f, kind });
  }

  const { data: last, error: lastError } = await supabase.from('order_proofs').select('version').eq('order_id', orderId).order('version', { ascending: false }).limit(1);
  if (lastError) return isMissingTable(lastError) ? fail(SETUP, 503) : fail(lastError.message, 500);
  const version = (last?.[0]?.version || 0) + 1;

  const proofId = randomUUID();
  const stored = [];
  const rows = [];
  try {
    for (let i = 0; i < prepared.length; i += 1) {
      const base = `${orderId}/v${version}/${randomUUID()}`;
      const hires = `${base}-original.${prepared[i].kind.ext}`;
      const preview = `${base}-preview.jpg`;
      const up1 = await supabase.storage.from(PROOF_BUCKET).upload(hires, prepared[i].bytes, { contentType: prepared[i].kind.mime });
      if (up1.error) throw up1.error;
      stored.push(hires);
      const up2 = await supabase.storage.from(PROOF_BUCKET).upload(preview, prepared[i].preview, { contentType: 'image/jpeg' });
      if (up2.error) throw up2.error;
      stored.push(preview);
      rows.push({ proof_id: proofId, position: i + 1, label: prepared.length > 1 ? `Option ${String.fromCharCode(65 + i)}` : null, original_name: String(prepared[i].name).slice(0, 120), preview_path: preview, hires_path: hires });
    }
    const { error } = await supabase.from('order_proofs').insert({ id: proofId, order_id: orderId, version, status: 'draft', note: note(message, 1000) || null });
    if (error) throw error;
    const { error: filesError } = await supabase.from('order_proof_files').insert(rows);
    if (filesError) throw filesError;
  } catch (e) {
    console.error('saving proof failed:', e?.message);
    await supabase.from('order_proofs').delete().eq('id', proofId);
    if (stored.length) await supabase.storage.from(PROOF_BUCKET).remove(stored);
    return fail('The proof could not be saved. Please try again.', 500);
  }
  await logEvent(orderId, 'proof', `Uploaded proof v${version} (${prepared.length} ${prepared.length === 1 ? 'image' : 'options'}), not sent yet`, actor);
  return { status: 200, body: { id: proofId, version } };
}

// Admin view of every proof on an order, with links to the files.
export async function listProofs(orderId) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('order_proofs')
    .select('id, version, status, note, customer_notes, chosen_file_id, sent_at, decided_at, created_at, token, order_proof_files(id, position, label, original_name, preview_path, hires_path)')
    .eq('order_id', orderId).order('version', { ascending: false });
  if (error) {
    if (isMissingTable(error)) return { ready: false, proofs: [] };
    throw error;
  }
  const proofs = await Promise.all((data || []).map(async (p) => {
    const files = await Promise.all([...(p.order_proof_files || [])].sort((a, b) => a.position - b.position).map(async (f) => ({
      id: f.id, label: f.label, name: f.original_name,
      previewUrl: await signed(supabase, f.preview_path, 900),
      hiresUrl: await signed(supabase, f.hires_path, 900, { download: f.original_name || 'artwork' }),
    })));
    const { order_proof_files, token, ...rest } = p;
    return { ...rest, link: token && p.status === 'sent' ? proofUrl(token) : null, files };
  }));
  return { ready: true, proofs };
}

// Sends a draft to the customer: makes the secret link, emails it, and puts
// the order in "proof sent".
export async function sendProof(orderId, proofId, actor) {
  if (!isUuid(orderId) || !isUuid(proofId)) return fail('Invalid proof');
  const supabase = getSupabaseAdmin();
  const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (!order) return fail('Order not found', 404);
  if (FINISHED.includes(order.status)) return fail(`This order is ${STATUS_LABELS[order.status].toLowerCase()}`);
  if (!order.customer_email) return fail('This order has no customer email to send the proof to');
  const { data: proof } = await supabase.from('order_proofs').select('*, order_proof_files(id)').eq('id', proofId).eq('order_id', orderId).maybeSingle();
  if (!proof) return fail('Proof not found', 404);
  if (proof.status !== 'draft') return fail('This proof was already sent');
  const count = (proof.order_proof_files || []).length;
  if (!count) return fail('This proof has no images');

  const token = randomBytes(24).toString('base64url');
  const { data: sentProof, error } = await supabase.from('order_proofs')
    .update({ status: 'sent', token, sent_at: new Date().toISOString() }).eq('id', proofId).eq('status', 'draft').select('id').maybeSingle();
  if (error) return fail(error.message, 500);
  if (!sentProof) return fail('This proof was already sent');
  // An older proof still waiting for an answer is replaced by this one.
  await supabase.from('order_proofs').update({ status: 'superseded' }).eq('order_id', orderId).eq('status', 'sent').neq('id', proofId);
  await supabase.from('orders').update({ status: 'proof_sent', updated_at: new Date().toISOString() }).eq('id', orderId);
  await logEvent(orderId, 'proof', `Sent proof v${proof.version} to the customer`, actor);

  const sent = await sendProofEmail(order, { version: proof.version, token, note: proof.note, options: count });
  await logEvent(orderId, 'email', sent.success ? 'Proof email sent to the customer' : `Proof email failed: ${sent.error}`, actor);
  return { status: 200, body: { sent: true, emailed: sent.success, link: proofUrl(token) } };
}

export async function deleteDraft(orderId, proofId, actor) {
  if (!isUuid(orderId) || !isUuid(proofId)) return fail('Invalid proof');
  const supabase = getSupabaseAdmin();
  const { data: proof } = await supabase.from('order_proofs').select('id, version, status, order_proof_files(preview_path, hires_path)').eq('id', proofId).eq('order_id', orderId).maybeSingle();
  if (!proof) return fail('Proof not found', 404);
  if (proof.status !== 'draft') return fail('Only a proof that was not sent can be deleted');
  const paths = (proof.order_proof_files || []).flatMap((f) => [f.preview_path, f.hires_path]);
  if (paths.length) await supabase.storage.from(PROOF_BUCKET).remove(paths);
  await supabase.from('order_proofs').delete().eq('id', proofId);
  await logEvent(orderId, 'proof', `Deleted draft proof v${proof.version}`, actor);
  return { status: 200, body: { success: true } };
}

// ---- customer: the proof page ---------------------------------------------

const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

async function loadByToken(token) {
  if (!TOKEN.test(String(token || ''))) return null;
  const supabase = getSupabaseAdmin();
  const { data: proof, error } = await supabase.from('order_proofs')
    .select('*, order_proof_files(id, position, label, preview_path)').eq('token', token).neq('status', 'draft').maybeSingle();
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  if (!proof) return null;
  const { data: order } = await supabase.from('orders').select('id, order_id, status, customer_name, customer_email, revision_count, product_name, items, is_digital, custom_order').eq('id', proof.order_id).maybeSingle();
  return order ? { proof, order, supabase } : null;
}

// What the customer's proof page shows. Never includes the clean file.
export async function proofForCustomer(token) {
  const found = await loadByToken(token);
  if (!found) return fail('This proof link is not valid.', 404);
  const { proof, order, supabase } = found;
  const files = await Promise.all([...(proof.order_proof_files || [])].sort((a, b) => a.position - b.position).map(async (f) => ({
    id: f.id, label: f.label, previewUrl: await signed(supabase, f.preview_path, 3600),
  })));
  let latest = null;
  if (proof.status === 'superseded') {
    const { data } = await supabase.from('order_proofs').select('token').eq('order_id', order.id).eq('status', 'sent').order('version', { ascending: false }).limit(1);
    latest = data?.[0]?.token ? proofUrl(data[0].token) : null;
  }
  const used = order.revision_count || 0;
  return {
    status: 200,
    body: {
      orderNumber: order.order_id,
      customerName: String(order.customer_name || '').trim().split(/\s+/)[0] || null,
      version: proof.version,
      status: proof.status,
      note: proof.note,
      files,
      chosenFileId: proof.chosen_file_id,
      customerNotes: proof.status === 'changes_requested' ? proof.customer_notes : null,
      revisionsLeft: Math.max(0, FREE_REVISIONS - used),
      freeRevisions: FREE_REVISIONS,
      latestUrl: latest,
    },
  };
}

// The customer approves, or asks for changes.
export async function decideProof(token, { action, confirm, notes, fileId }) {
  const found = await loadByToken(token);
  if (!found) return fail('This proof link is not valid.', 404);
  const { proof, order, supabase } = found;
  if (proof.status !== 'sent') {
    return fail(proof.status === 'superseded' ? 'A newer version was sent. Please use the latest link in your email.' : 'A decision was already made on this proof.', 409);
  }
  if (FINISHED.includes(order.status)) return fail('This order can no longer be changed.', 409);
  const fileIds = (proof.order_proof_files || []).map((f) => f.id);

  if (action === 'approve') {
    if (confirm !== true) return fail('Please tick the box to confirm the spelling, your pet\'s name and the colors are right.');
    let chosen = fileIds[0];
    if (fileIds.length > 1) {
      if (!fileIds.includes(fileId)) return fail('Please choose the option you like best.');
      chosen = fileId;
    }
    const { data: updated } = await supabase.from('order_proofs')
      .update({ status: 'approved', chosen_file_id: chosen, decided_at: new Date().toISOString() }).eq('id', proof.id).eq('status', 'sent').select('id').maybeSingle();
    if (!updated) return fail('A decision was already made on this proof.', 409);
    await supabase.from('orders').update({ status: 'approved', updated_at: new Date().toISOString() }).eq('id', order.id);
    await logEvent(order.id, 'proof', `Customer approved proof v${proof.version}${fileIds.length > 1 ? ` (chose ${(proof.order_proof_files.find((f) => f.id === chosen) || {}).label || 'an option'})` : ''}`, 'customer');
    const [mailCustomer, mailAdmin] = await Promise.all([sendApprovedEmail(order), sendAdminApprovedAlert(order, { version: proof.version })]);
    if (!mailAdmin.success) console.error('admin approval alert failed:', mailAdmin.error);
    if (!mailCustomer.success && mailCustomer.error !== 'No customer email') console.error('approval email failed:', mailCustomer.error);
    return { status: 200, body: { decision: 'approved' } };
  }

  if (action === 'changes') {
    const text = note(notes, 1500);
    if (text.length < 5) return fail('Please tell us what you would like changed.');
    if ((order.revision_count || 0) >= FREE_REVISIONS) {
      return fail(`The ${FREE_REVISIONS} included rounds of changes have been used. Please email info@petnicstudio.com and we will help.`, 403);
    }
    const { data: updated } = await supabase.from('order_proofs')
      .update({ status: 'changes_requested', customer_notes: text, decided_at: new Date().toISOString() }).eq('id', proof.id).eq('status', 'sent').select('id').maybeSingle();
    if (!updated) return fail('A decision was already made on this proof.', 409);
    await supabase.from('orders').update({ status: 'revision_requested', revision_count: (order.revision_count || 0) + 1, updated_at: new Date().toISOString() }).eq('id', order.id);
    await logEvent(order.id, 'proof', `Customer asked for changes to proof v${proof.version}: ${text.slice(0, 200)}`, 'customer');
    const [mailCustomer, mailAdmin] = await Promise.all([sendChangesReceivedEmail(order), sendAdminChangesAlert(order, { version: proof.version, notes: text })]);
    if (!mailAdmin.success) console.error('admin changes alert failed:', mailAdmin.error);
    if (!mailCustomer.success && mailCustomer.error !== 'No customer email') console.error('changes email failed:', mailCustomer.error);
    return { status: 200, body: { decision: 'changes' } };
  }
  return fail('Unknown action');
}

// For the customer's order page: the proof they are being asked to review.
export async function waitingProofLink(orderId) {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from('order_proofs').select('token, version').eq('order_id', orderId).eq('status', 'sent').order('version', { ascending: false }).limit(1);
  if (error) return null;
  return data?.[0]?.token ? { url: proofUrl(data[0].token), version: data[0].version } : null;
}
