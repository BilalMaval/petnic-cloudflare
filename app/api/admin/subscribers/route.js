import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { isMissingTable, SETUP_MESSAGE } from '@/lib/subscribers';
import { isUuid } from '@/lib/coupons';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE = 1000;

export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const supabase = getSupabaseAdmin();
  // The database returns at most 1000 rows per request, so read in pages.
  const rows = [];
  for (let from = 0; from < 40 * PAGE; from += PAGE) {
    const { data, error } = await supabase.from('subscribers')
      // never the private token
      .select('id, email, status, source, reward_type, download_count, created_at, confirmed_at')
      .order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    if (error) {
      if (isMissingTable(error)) return NextResponse.json({ subscribers: [], setupRequired: true, message: SETUP_MESSAGE });
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return NextResponse.json({ subscribers: rows });
}

export async function DELETE(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const id = new URL(request.url).searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid subscriber id' }, { status: 400 });
  const { data, error } = await getSupabaseAdmin().from('subscribers').delete().eq('id', id).select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Subscriber not found' }, { status: 404 });
  return NextResponse.json({ success: true });
}
