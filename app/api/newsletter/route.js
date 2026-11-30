import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { sendEmail } from '@/lib/email';

export async function POST(request) {
  const supabase = getSupabaseAdmin();
  const { email } = await request.json();

  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 });

  const { error } = await supabase.from('newsletter').upsert(
    { email, subscribed_at: new Date().toISOString() },
    { onConflict: 'email' }
  );

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Welcome email, from the same verified sender as every other email.
  const result = await sendEmail({
    to: email,
    subject: 'Welcome to PETNIC STUDIO!',
    htmlContent: '<h2>Welcome to PETNIC STUDIO!</h2><p>Thank you for subscribing. Get ready for exclusive offers, pet care tips, and new product launches.</p><p>Use code <strong>WELCOME15</strong> for 15% off your first order!</p>',
  });
  if (!result.success) console.error('newsletter welcome email not sent:', result.error);

  return NextResponse.json({ success: true, message: 'Subscribed successfully' });
}
