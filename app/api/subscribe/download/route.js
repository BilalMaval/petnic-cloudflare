import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { findByToken } from '@/lib/subscribers';
import { extensionFromUrl } from '@/lib/orders-finalize';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Streams a subscriber's free product. Needs their private token and a
// confirmed email; the storage URL is never sent to the browser.
export async function GET(request) {
  try {
    const subscriber = await findByToken(new URL(request.url).searchParams.get('token'));
    if (!subscriber?.confirmed_at || subscriber.reward_type !== 'free_product') {
      return NextResponse.json({ error: 'This download link is not valid. Confirm your email first.' }, { status: 404 });
    }
    const supabase = getSupabaseAdmin();
    const { data: product } = await supabase.from('products')
      .select('slug, download_file_url').eq('id', subscriber.reward_product_id).maybeSingle();
    if (!product?.download_file_url) return NextResponse.json({ error: 'This file is no longer available' }, { status: 404 });

    const upstream = await fetch(product.download_file_url);
    if (!upstream.ok || !upstream.body) return NextResponse.json({ error: 'The file could not be retrieved' }, { status: 502 });

    await supabase.from('subscribers').update({ download_count: (subscriber.download_count || 0) + 1 }).eq('id', subscriber.id);

    const ext = extensionFromUrl(product.download_file_url);
    const headers = new Headers({
      'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${product.slug || 'gift'}${ext ? `.${ext}` : ''}"`,
      'Cache-Control': 'private, no-store',
    });
    const length = upstream.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new Response(upstream.body, { status: 200, headers });
  } catch (e) {
    console.error('subscriber download failed:', e);
    return NextResponse.json({ error: 'The file could not be retrieved' }, { status: 500 });
  }
}
