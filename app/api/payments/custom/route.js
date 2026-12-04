import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase';
import { stripeClient } from '@/lib/stripe';
import { verifyAuth } from '@/lib/auth';
import { allowRequest, clientIp } from '@/lib/rate-limit';
import { createCustomCheckout } from '@/lib/custom-checkout';
import { resolveCartUploads } from '@/lib/order-uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  if (!allowRequest(`custom-checkout:${clientIp(request)}`, 8, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute and try again.' }, { status: 429 });
  }

  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }

  try {
    const user = await verifyAuth(request);
    const result = await createCustomCheckout(body, {
      // Taken from the request, never from the client body.
      origin: new URL(request.url).origin,
      userId: user?.userId || null,
      supabase: getSupabaseAdmin(),
      stripe: stripeClient,
      newId: randomUUID,
      resolveUploads: resolveCartUploads,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Custom checkout error:', error);
    return NextResponse.json({ error: 'Payment could not be started. Please try again.' }, { status: 500 });
  }
}
