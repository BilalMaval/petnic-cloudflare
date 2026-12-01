import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { isMissingTable, isUuid, refreshProductPages, SETUP_MESSAGE } from '@/lib/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PAGE = 20;

export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const page = Math.max(0, parseInt(searchParams.get('page') || '0', 10) || 0);
  const supabase = getSupabaseAdmin();

  let query = supabase.from('reviews')
    .select('id, product_id, rating, title, comment, name, email, verified, approved, source, created_at, products(name, slug)', { count: 'exact' })
    .order('created_at', { ascending: false }).order('id')
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (status === 'visible') query = query.eq('approved', true);
  if (status === 'hidden') query = query.eq('approved', false);

  const { data, count, error } = await query;
  if (error) {
    if (isMissingTable(error)) return NextResponse.json({ reviews: [], setupRequired: true, message: SETUP_MESSAGE });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  const tally = (approved) => supabase.from('reviews').select('id', { count: 'exact', head: true }).eq('approved', approved);
  const [visible, hidden] = await Promise.all([tally(true), tally(false)]);
  return NextResponse.json({ reviews: data || [], matching: count || 0, pageSize: PAGE, visible: visible.count || 0, hidden: hidden.count || 0 });
}

// Approve (show) or hide a review.
export async function PATCH(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const body = await request.json().catch(() => ({}));
  if (!isUuid(body.id) || typeof body.approved !== 'boolean') {
    return NextResponse.json({ error: 'Review id and approved (true or false) are required' }, { status: 400 });
  }
  const { data, error } = await getSupabaseAdmin().from('reviews')
    .update({ approved: body.approved, updated_at: new Date().toISOString() })
    .eq('id', body.id).select('id, approved, products(slug)').maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Review not found' }, { status: 404 });
  refreshProductPages(data.products?.slug);
  return NextResponse.json({ review: { id: data.id, approved: data.approved } });
}
