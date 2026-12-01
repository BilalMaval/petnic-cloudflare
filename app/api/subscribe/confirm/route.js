import { NextResponse } from 'next/server';
import { confirmSubscriber } from '@/lib/subscribers';
import { allowRequest, clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// POST only: mail scanners open links automatically, and a plain visit must
// not change anything.
export async function POST(request) {
  if (!allowRequest(`subscribe-confirm:${clientIp(request)}`, 20, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute.' }, { status: 429 });
  }
  try {
    const body = await request.json().catch(() => ({}));
    const result = await confirmSubscriber(body?.token);
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('confirm failed:', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
