import { NextResponse } from 'next/server';
import { subscribe } from '@/lib/subscribers';
import { allowRequest, clientIp } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  if (!allowRequest(`subscribe:${clientIp(request)}`, 5, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute and try again.' }, { status: 429 });
  }
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  // Hidden field that people never see; only bots fill it in.
  if (body?.website) return NextResponse.json({ success: true, message: 'Check your email to confirm.' });
  try {
    const result = await subscribe(body?.email, body?.source);
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('subscribe failed:', e);
    return NextResponse.json({ error: 'Sign-up failed. Please try again.' }, { status: 500 });
  }
}
