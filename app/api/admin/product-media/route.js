import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { MAX_VIDEO_MB } from '@/lib/media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BUCKET = 'product-images';
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };
const extOf = (name) => String(name || '').split('.').pop().toLowerCase();

// What the file really is, from its first bytes (the browser's claim is ignored).
function sniffVideo(b) {
  if (b.length >= 12 && String.fromCharCode(...b.slice(4, 8)) === 'ftyp') return 'mp4-family';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  return null;
}

// Product videos go straight from the admin's browser to storage (they are too big
// to pass through the site). Two steps:
//   { action: 'start', name, size }  -> a one-time upload link
//   { action: 'complete', path }     -> checks what arrived; returns the public URL
export async function POST(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const body = await request.json().catch(() => ({}));
  const supabase = getSupabaseAdmin();

  if (body.action === 'start') {
    const ext = extOf(body.name);
    const size = Number(body.size);
    if (!TYPES[ext]) return NextResponse.json({ error: 'Please choose an MP4, WebM or MOV video' }, { status: 400 });
    if (!Number.isFinite(size) || size < 1) return NextResponse.json({ error: 'The file is empty' }, { status: 400 });
    if (size > MAX_VIDEO_MB * 1024 * 1024) return NextResponse.json({ error: `Videos can be up to ${MAX_VIDEO_MB} MB. Compress it, or paste a YouTube or Vimeo link instead.` }, { status: 400 });
    const path = `videos/${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ path, token: data.token, contentType: TYPES[ext] });
  }

  if (body.action === 'complete') {
    const path = String(body.path || '');
    if (!/^videos\/[\w.-]+\.(mp4|m4v|webm|mov)$/i.test(path)) return NextResponse.json({ error: 'Invalid file' }, { status: 400 });
    const { data: { publicUrl } } = supabase.storage.from(BUCKET).getPublicUrl(path);
    const discard = async (message) => { await supabase.storage.from(BUCKET).remove([path]); return NextResponse.json({ error: message }, { status: 400 }); };
    let head;
    try { head = await fetch(publicUrl, { headers: { Range: 'bytes=0-63' } }); } catch { return discard('The video could not be checked. Please try again.'); }
    if (!head.ok) return discard('The video did not arrive. Please try again.');
    const total = Number((head.headers.get('content-range') || '').split('/')[1]) || Number(head.headers.get('content-length')) || 0;
    const kind = sniffVideo(new Uint8Array(await head.arrayBuffer()));
    if (!kind) return discard('This file is not a video we can use. Please upload an MP4 or WebM file.');
    if (total > MAX_VIDEO_MB * 1024 * 1024) return discard(`Videos can be up to ${MAX_VIDEO_MB} MB.`);
    return NextResponse.json({ url: publicUrl });
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
