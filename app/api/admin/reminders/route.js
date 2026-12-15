import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { runDueJobs } from '@/lib/proof-reminders';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Admin: GET shows what is due, POST sends it now (the same job the hourly timer runs).
export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json(await runDueJobs({ dryRun: true }));
}

export async function POST(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json(await runDueJobs());
}
