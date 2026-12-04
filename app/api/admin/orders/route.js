import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { updateOrder, resolveDigital } from '@/lib/fulfillment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  const supabase = getSupabaseAdmin();
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');

  let query = supabase.from('orders').select('*').order('created_at', { ascending: false });
  if (status && status !== 'all') query = query.eq('status', status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const orders = await resolveDigital(data || []);

  // Customer files per order, for the list's badges. Skipped until the
  // uploads table exists.
  const { data: files, error: filesError } = orders.length
    ? await supabase.from('order_uploads').select('order_id, review_status').in('order_id', orders.map((o) => o.id))
    : { data: [] };
  if (filesError) return NextResponse.json({ orders });
  const summary = {};
  for (const f of files || []) {
    const s = (summary[f.order_id] ||= { total: 0, pending: 0, rejected: 0 });
    s.total += 1;
    if (f.review_status === 'pending') s.pending += 1;
    if (f.review_status === 'needs_new') s.rejected += 1;
  }
  return NextResponse.json({
    orders: orders.map((o) => ({
      ...o,
      file_count: summary[o.id]?.total || 0,
      files_unchecked: summary[o.id]?.pending || 0,
      files_rejected: summary[o.id]?.rejected || 0,
    })),
  });
}

// The status drop-down in the list. Goes through the same code as the detail
// panel, so every change is recorded in the order's history.
export async function PUT(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { id, status } = await request.json().catch(() => ({}));
  if (!id || !status) return NextResponse.json({ error: 'Order ID and status required' }, { status: 400 });
  const result = await updateOrder(id, { status }, { actor: admin.email || 'admin' });
  return NextResponse.json(result.status === 200 ? { order: result.body.order } : result.body, { status: result.status });
}
