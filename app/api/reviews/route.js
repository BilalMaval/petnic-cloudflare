import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin, verifyAuth } from '@/lib/auth';
import { allowRequest, clientIp } from '@/lib/rate-limit';
import { FILTERS, isMissingTable, isUuid, listReviews, refreshProductPages, submitReview } from '@/lib/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Public: approved reviews of a product. Never includes emails.
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const productId = searchParams.get('productId') || '';
  if (!isUuid(productId)) return NextResponse.json({ error: 'productId is required' }, { status: 400 });
  const filter = FILTERS.includes(searchParams.get('filter')) ? searchParams.get('filter') : 'all';
  const offset = Math.min(10000, Math.max(0, parseInt(searchParams.get('offset') || '0', 10) || 0));

  const result = await listReviews(productId, { filter, offset });
  if (result.error) {
    if (isMissingTable(result.error)) return NextResponse.json({ available: false });
    console.error('list reviews failed:', result.error);
    return NextResponse.json({ error: 'Could not load reviews' }, { status: 500 });
  }
  return NextResponse.json({ available: true, ...result });
}

export async function POST(request) {
  const ip = clientIp(request);
  if (!allowRequest(`review:${ip}`, 5, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute and try again.' }, { status: 429 });
  }
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }); }
  // Hidden field that people never see; only bots fill it in.
  if (body?.website) return NextResponse.json({ review: null, pending: true }, { status: 201 });
  try {
    const result = await submitReview(body, { ip, user: await verifyAuth(request) });
    return NextResponse.json(result.body, { status: result.status });
  } catch (e) {
    console.error('submit review failed:', e);
    return NextResponse.json({ error: 'Could not save your review. Please try again.' }, { status: 500 });
  }
}

// Admin only.
export async function DELETE(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  const id = new URL(request.url).searchParams.get('id');
  if (!isUuid(id)) return NextResponse.json({ error: 'Invalid review id' }, { status: 400 });
  const { data, error } = await getSupabaseAdmin().from('reviews').delete().eq('id', id).select('product_id, products(slug)');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Review not found' }, { status: 404 });
  refreshProductPages(data[0].products?.slug);
  return NextResponse.json({ success: true });
}
