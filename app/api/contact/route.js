import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { sendEmail, escapeHtml } from '@/lib/email';

// Contact form recipient emails
const CONTACT_EMAILS = ['info@petnicstudio.com', 'sufyan.afzalk@gmail.com'];

export async function POST(request) {
  const supabase = getSupabaseAdmin();
  const body = await request.json();
  const { name, email, subject, message } = body;

  if (!name || !email || !message) {
    return NextResponse.json({ error: 'Name, email and message are required' }, { status: 400 });
  }

  const { error } = await supabase.from('contact_submissions').insert({ name, email, subject, message });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Notify both admin inboxes. The message is already saved, so a mail problem
  // is logged but doesn't fail the request. Visitor input is escaped.
  const safe = { name: escapeHtml(name), email: escapeHtml(email), subject: escapeHtml(subject || 'N/A'), message: escapeHtml(message) };
  const result = await sendEmail({
    to: CONTACT_EMAILS,
    // "Reply" in the admin's inbox answers the visitor directly.
    replyTo: /^[^s@]+@[^s@]+.[^s@]+$/.test(email) ? email : undefined,
    subject: `New Contact Form: ${subject || 'No subject'}`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #1A1A2E; border-bottom: 2px solid #F97316; padding-bottom: 10px;">New Contact Form Submission</h2>
        <p><strong>Name:</strong> ${safe.name}</p>
        <p><strong>Email:</strong> ${safe.email}</p>
        <p><strong>Subject:</strong> ${safe.subject}</p>
        <div style="margin-top: 20px; padding: 15px; background: #f9f9f9; border-radius: 8px;">
          <p style="color: #333; white-space: pre-wrap;">${safe.message}</p>
        </div>
      </div>`,
  });
  if (!result.success) console.error('contact notification email not sent:', result.error);

  return NextResponse.json({ success: true, message: 'Message sent successfully' });
}
