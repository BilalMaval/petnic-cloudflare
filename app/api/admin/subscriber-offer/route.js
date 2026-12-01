import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { getOffer, parseOfferInput, SETUP_MESSAGE } from '@/lib/subscribers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// The offer plus the choices the form needs.
export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  try {
    const offer = await getOffer();
    if (offer === null) return NextResponse.json({ setupRequired: true, message: SETUP_MESSAGE });
    const supabase = getSupabaseAdmin();
    const [{ data: products }, { data: coupons }] = await Promise.all([
      supabase.from('products').select('id, name, download_file_url').order('name'),
      supabase.from('coupons').select('code, is_active, expires_at').order('created_at', { ascending: false }),
    ]);
    return NextResponse.json({
      offer,
      products: (products || []).filter((p) => p.download_file_url).map((p) => ({ id: p.id, name: p.name })),
      coupons: (coupons || []).filter((c) => c.is_active && (!c.expires_at || new Date(c.expires_at) > new Date())).map((c) => c.code),
    });
  } catch (e) {
    console.error('admin offer load failed:', e);
    return NextResponse.json({ error: 'Could not load the offer' }, { status: 500 });
  }
}

export async function PUT(request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body' }, { status: 400 }); }
  try {
    if ((await getOffer()) === null) return NextResponse.json({ error: SETUP_MESSAGE }, { status: 503 });
    const parsed = await parseOfferInput(body);
    if (parsed.error) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { data, error } = await getSupabaseAdmin().from('subscriber_offer')
      .upsert({ id: 1, ...parsed.values }).select('*').single();
    if (error) throw error;
    return NextResponse.json({ offer: data });
  } catch (e) {
    console.error('admin offer save failed:', e);
    return NextResponse.json({ error: 'Could not save the offer' }, { status: 500 });
  }
}
