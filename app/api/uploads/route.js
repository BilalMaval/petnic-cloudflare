import { NextResponse } from 'next/server';
import { allowRequest, clientIp } from '@/lib/rate-limit';
import { completeUpload, removeUpload, startUpload, sweepUnusedUploads } from '@/lib/order-uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Customer files for an order.
//   POST { action: 'start', name, size, sessionId? }  -> one-time upload link
//   POST { action: 'complete', id }                    -> checks what arrived
//   DELETE ?id=...                                     -> removes an unused file
// The file itself goes from the browser to private storage, not through here.
export async function POST(request) {
  const ip = clientIp(request);
  if (!allowRequest(`upload:${ip}`, 20, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many uploads. Please wait a minute and try again.' }, { status: 429 });
  }
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  try {
    if (body?.action === 'start') {
      // Now and then, clear away files nobody used.
      if (Math.random() < 0.1) sweepUnusedUploads();
      const result = await startUpload({ name: body.name, size: body.size, ip, sessionId: body.sessionId, productId: body.productId });
      return NextResponse.json(result.body, { status: result.status });
    }
    if (body?.action === 'complete') {
      const result = await completeUpload(body.id);
      return NextResponse.json(result.body, { status: result.status });
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (e) {
    console.error('upload failed:', e);
    return NextResponse.json({ error: 'The upload failed. Please try again.' }, { status: 500 });
  }
}

export async function DELETE(request) {
  if (!allowRequest(`upload-delete:${clientIp(request)}`, 30, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }
  try {
    const result = await removeUpload(new URL(request.url).searchParams.get('id'));
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('remove upload failed:', e);
    return NextResponse.json({ error: 'Could not remove the file' }, { status: 500 });
  }
}
