import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { createProofDraft, deleteDraft, listProofs, sendProof, MAX_PROOF_BYTES, MAX_PROOF_FILES } from '@/lib/proofs';
import { isUuid } from '@/lib/coupons';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Artwork proofs for one order (admin only).
export async function GET(request, { params }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid order id' }, { status: 400 });
  try {
    return NextResponse.json(await listProofs(id));
  } catch (e) {
    console.error('listing proofs failed:', e);
    return NextResponse.json({ error: 'Could not load the proofs' }, { status: 500 });
  }
}

// Upload the next version as a draft: multipart form with `files` and `note`.
export async function POST(request, { params }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  let form;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: 'Invalid upload' }, { status: 400 }); }
  const isFile = (f) => f && typeof f === 'object' && 'arrayBuffer' in f;
  const picked = form.getAll('files').filter(isFile);
  const previews = form.getAll('previews').filter(isFile);
  if (previews.length !== picked.length) return NextResponse.json({ error: 'The watermarked previews are missing. Please reload the admin page and try again.' }, { status: 400 });
  if (picked.length > MAX_PROOF_FILES) return NextResponse.json({ error: `Up to ${MAX_PROOF_FILES} images` }, { status: 400 });
  if (picked.some((f) => f.size > MAX_PROOF_BYTES)) return NextResponse.json({ error: 'Each image must be under 25 MB' }, { status: 400 });
  try {
    const files = await Promise.all(picked.map(async (f, i) => ({ name: f.name || 'artwork', bytes: new Uint8Array(await f.arrayBuffer()), preview: new Uint8Array(await previews[i].arrayBuffer()) })));
    const result = await createProofDraft(id, files, form.get('note'), admin.email || 'admin');
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('proof upload failed:', e);
    return NextResponse.json({ error: 'The upload failed. Please try again.' }, { status: 500 });
  }
}

// { action: 'send' | 'delete', proofId }
export async function PATCH(request, { params }) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const actor = admin.email || 'admin';
  try {
    const result = body.action === 'send' ? await sendProof(id, body.proofId, actor)
      : body.action === 'delete' ? await deleteDraft(id, body.proofId, actor)
        : { status: 400, body: { error: 'Unknown action' } };
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('proof action failed:', e);
    return NextResponse.json({ error: 'That did not work. Please try again.' }, { status: 500 });
  }
}
