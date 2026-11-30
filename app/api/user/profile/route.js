import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { verifyAuth } from '@/lib/auth';
import { listDownloadableFiles } from '@/lib/orders-finalize';

export async function GET(request) {
  const user = await verifyAuth(request);
  if (!user) return NextResponse.json({ error: 'Login required' }, { status: 401 });

  const supabase = getSupabaseAdmin();

  const { data: profile } = await supabase
    .from('users')
    .select('id, email, name, role, avatar_url, created_at')
    .eq('id', user.userId)
    .single();

  if (!profile?.email) return NextResponse.json({ error: 'Login required' }, { status: 401 });

  // Case-insensitive exact match: checkout may keep capitals the account
  // doesn't have. LIKE wildcards in the address are escaped.
  const emailPattern = profile.email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: orders } = await supabase
    .from('orders')
    .select('*')
    .ilike('customer_email', emailPattern)
    .order('created_at', { ascending: false });

  return NextResponse.json({ user: profile, orders: await withDownloads(supabase, orders || []) });
}

// Adds the downloadable files of each PAID order (never the storage URL).
async function withDownloads(supabase, orders) {
  const sessionIds = orders.map((o) => o.payment_session_id).filter(Boolean);
  if (sessionIds.length === 0) return orders;
  const { data: txs } = await supabase
    .from('payment_transactions')
    .select('session_id, payment_status, metadata')
    .in('session_id', sessionIds);
  const paid = new Map(
    (txs || []).filter((t) => t.payment_status === 'paid').map((t) => [t.session_id, t.metadata?.items || []])
  );
  const files = await listDownloadableFiles([...paid.values()].flat());
  return orders.map((o) => {
    const ids = new Set((paid.get(o.payment_session_id) || []).map((i) => i.product_id));
    return { ...o, downloads: files.filter((f) => ids.has(f.product_id)) };
  });
}

export async function PUT(request) {
  const user = await verifyAuth(request);
  if (!user) return NextResponse.json({ error: 'Login required' }, { status: 401 });

  const supabase = getSupabaseAdmin();
  const { name, avatar_url } = await request.json();

  const updates = { updated_at: new Date().toISOString() };
  if (name) updates.name = name;
  if (avatar_url) updates.avatar_url = avatar_url;

  const { data, error } = await supabase
    .from('users')
    .update(updates)
    .eq('id', user.userId)
    .select('id, email, name, role, avatar_url')
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ user: data });
}
