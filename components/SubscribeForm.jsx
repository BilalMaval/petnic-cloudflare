"use client";
import React, { useState } from 'react';
import Link from 'next/link';
import { Loader2, MailCheck } from 'lucide-react';

export const SUBSCRIBED_KEY = 'petnic_subscribed_v1';

// Email sign-up form used by the offer popup.
export default function SubscribeForm({ buttonText, source = 'popup', onDone, autoFocus = false }) {
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState(''); // bot trap, hidden from people
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, website, source }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setDone(data.message || 'Check your email to confirm.');
        try { window.localStorage.setItem(SUBSCRIBED_KEY, '1'); } catch {}
        onDone?.();
      } else {
        setError(data.error || 'Sign-up failed. Please try again.');
      }
    } catch {
      setError('Connection error. Please try again.');
    }
    setBusy(false);
  };

  if (done) {
    return (
      <div className="text-center py-2" role="status" data-testid="subscribe-done">
        <MailCheck className="w-12 h-12 text-green-500 mx-auto mb-3" />
        <p className="font-semibold text-[#1A1A2E] mb-1">Almost there!</p>
        <p className="text-sm text-[#4A4A68]">{done}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3" data-testid="subscribe-form">
      <input type="email" required autoFocus={autoFocus} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email address" aria-label="Email address" className="w-full px-4 py-3 rounded-xl border border-gray-200 text-gray-800 outline-none focus:ring-2 focus:ring-[#F97316]" />
      <input type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 bg-[#F97316] text-white py-3 rounded-xl font-bold hover:bg-[#EA6C10] transition-colors disabled:opacity-60">
        {busy && <Loader2 className="w-4 h-4 animate-spin" />}{buttonText}
      </button>
      <p className="text-xs text-gray-400 text-center">
        We&apos;ll email you offers and pet care tips. Unsubscribe any time. <Link href="/privacy" className="underline">Privacy Policy</Link>
      </p>
    </form>
  );
}
