import { NextResponse } from 'next/server';
import { getOffer } from '@/lib/subscribers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Only the popup's wording. The reward itself (file or coupon code) is never
// sent until the visitor confirms their email.
export async function GET() {
  try {
    const offer = await getOffer();
    if (!offer?.is_enabled) return NextResponse.json({ enabled: false });
    return NextResponse.json({
      enabled: true,
      headline: offer.headline,
      description: offer.description,
      buttonText: offer.button_text,
      delaySeconds: offer.delay_seconds,
    });
  } catch (e) {
    console.error('offer lookup failed:', e);
    return NextResponse.json({ enabled: false });
  }
}
