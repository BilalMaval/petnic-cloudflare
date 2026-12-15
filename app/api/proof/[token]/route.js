import { NextResponse } from 'next/server';
import { allowRequest, clientIp } from '@/lib/rate-limit';
import { decideProof, proofForCustomer } from '@/lib/proofs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

// The customer's proof page data. The secret link is the only credential.
export async function GET(request, { params }) {
  const ip = clientIp(request);
  if (!allowRequest(`proof-view:${ip}`, 60, 60 * 1000)) return NextResponse.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers });
  const { token } = await params;
  try {
    const result = await proofForCustomer(token);
    return NextResponse.json(result.body, { status: result.status, headers });
  } catch (e) {
    console.error('proof view failed:', e);
    return NextResponse.json({ error: 'Could not load your proof. Please try again.' }, { status: 500, headers });
  }
}

// { action: 'approve', confirm: true, fileId? } or { action: 'changes', notes }
export async function POST(request, { params }) {
  const ip = clientIp(request);
  if (!allowRequest(`proof-decide:${ip}`, 10, 60 * 1000)) return NextResponse.json({ error: 'Too many requests. Please wait a minute.' }, { status: 429, headers });
  const { token } = await params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers });
  try {
    const result = await decideProof(token, { action: body.action, confirm: body.confirm === true, notes: body.notes, fileId: body.fileId });
    return NextResponse.json(result.body, { status: result.status, headers });
  } catch (e) {
    console.error('proof decision failed:', e);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500, headers });
  }
}
