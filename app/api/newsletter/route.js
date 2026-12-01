import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { sendEmail } from '@/lib/email';
import { subscribe } from '@/lib/subscribers';
import { allowRequest, clientIp } from '@/lib/rate-limit';

export async function POST(request) {
  if (!allowRequest(`newsletter:${clientIp(request)}`, 5, 60 * 1000)) {
    return NextResponse.json({ error: 'Too many attempts. Please wait a minute and try again.' }, { status: 429 });
  }
  const supabase = getSupabaseAdmin();
  const { email } = await request.json();

  if (!email) return NextResponse.json({ error: 'Email required' }, { status: 400 });

  // Confirm-by-email subscriber system. The code below it only runs until
  // subscribers-migration.sql has been applied.
  let signup;
  try {
    signup = await subscribe(email, 'footer');
  } catch (e) {
    console.error('footer subscribe failed:', e);
    return NextResponse.json({ error: 'Sign-up failed. Please try again.' }, { status: 500 });
  }
  if (!signup.body.setupRequired) return NextResponse.json(signup.body, { status: signup.status });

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
