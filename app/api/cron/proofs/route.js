import { NextResponse } from 'next/server';
import { cronToken, sameText } from '@/lib/cron';
import { runDueJobs } from '@/lib/proof-reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Called every hour by the Worker's scheduled trigger (custom-worker.js).
export async function POST(request) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) return NextResponse.json({ error: 'Not configured' }, { status: 503 });
  const given = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!given || !sameText(given, await cronToken(secret))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    const result = await runDueJobs();
    console.log('hourly jobs:', JSON.stringify(result));
    return NextResponse.json(result);
  } catch (e) {
    console.error('hourly jobs failed:', e);
    return NextResponse.json({ error: 'Failed' }, { status: 500 });
  }
}
