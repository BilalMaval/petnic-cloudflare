import { NextResponse } from 'next/server';
import { unsubscribe } from '@/lib/subscribers';
import { allowRequest, clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST only, so a mail scanner opening the link can't unsubscribe anyone.
export async function POST(request) {
  if (!allowRequest(`subscribe-unsubscribe:${clientIp(request)}`, 20, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute.' }, { status: 429 });
  }
  try {
    const body = await request.json().catch(() => ({}));
    const result = await unsubscribe(body?.token);
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('unsubscribe failed:', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
