"use client";
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle, Download, Gift, Loader2, MailX } from 'lucide-react';
import ReviewPopup from './reviews/ReviewPopup';

// The pages behind the "confirm" and "unsubscribe" links in subscriber emails.
export default function SubscribeLink({ action }) {
  const confirming = action === 'confirm';
  const [token, setToken] = useState('');
  const [state, setState] = useState(confirming ? 'working' : 'ask');
  const [reward, setReward] = useState(null);
  const [error, setError] = useState('');
  const [downloaded, setDownloaded] = useState(false);
  const started = useRef(false);

  const run = async (value) => {
    setState('working');
    try {
      const res = await fetch(`/api/subscribe/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || 'This link is not valid'); setState('error'); return; }
      setReward(data.reward || null);
      setState('done');
    } catch {
      setError('Connection error. Please reload the page.');
      setState('error');
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const value = new URLSearchParams(window.location.search).get('token') || '';
    setToken(value);
    // Confirming runs by itself; unsubscribing waits for a click.
    if (confirming) run(value);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md text-center" data-testid={`subscribe-${action}`}>
        {state === 'working' && <><Loader2 className="w-12 h-12 text-[#F97316] animate-spin mx-auto mb-4" /><p className="text-[#4A4A68]">One moment...</p></>}

        {state === 'ask' && (
          <>
            <MailX className="w-12 h-12 text-gray-400 mx-auto mb-4" />
            <h1 className="text-2xl font-bold text-[#1A1A2E] mb-3">Unsubscribe?</h1>
            <p className="text-[#4A4A68] mb-6">You will stop receiving our offers and tips. Order emails are not affected.</p>
            <button onClick={() => run(token)} className="bg-[#1A1A2E] text-white px-6 py-3 rounded-xl font-semibold">Yes, unsubscribe me</button>
          </>
        )}

        {state === 'error' && (
          <>
            <h1 className="text-2xl font-bold text-[#1A1A2E] mb-3">That didn&apos;t work</h1>
            <p className="text-[#4A4A68] mb-6">{error}</p>
            <Link href="/" className="text-[#F97316] font-semibold hover:underline">Go to the home page</Link>
          </>
        )}

        {state === 'done' && !confirming && (
          <>
            <CheckCircle className="w-12 h-12 text-green-500 mx-auto mb-4" />
            <h1 className="text-2xl font-bold text-[#1A1A2E] mb-3">You&apos;re unsubscribed</h1>
            <Link href="/" className="text-[#F97316] font-semibold hover:underline">Go to the home page</Link>
          </>
        )}

        {state === 'done' && confirming && (
          <>
            {reward ? <Gift className="w-14 h-14 text-[#F97316] mx-auto mb-4" /> : <CheckCircle className="w-14 h-14 text-green-500 mx-auto mb-4" />}
            <h1 className="text-2xl font-bold text-[#1A1A2E] mb-3" style={{ fontFamily: 'Playfair Display, serif' }}>{reward ? 'Your gift is ready!' : 'You’re subscribed!'}</h1>
            {reward?.type === 'free_product' && (
              <>
                <p className="text-[#4A4A68] mb-5">{reward.title}</p>
                {downloaded && <ReviewPopup products={[{ id: reward.productId, name: reward.title }]} source="free_download" openAfterMs={2000} />}
                <a href={reward.downloadUrl} download onClick={() => setDownloaded(true)} className="inline-flex items-center gap-2 bg-green-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-green-700" data-testid="gift-download"><Download className="w-4 h-4" />Download my gift</a>
              </>
            )}
            {reward?.type === 'coupon' && (
              <>
                <p className="text-[#4A4A68] mb-3">Use this code in your cart or at checkout:</p>
                <p className="text-2xl font-bold tracking-widest bg-orange-50 rounded-xl py-4 mb-4 text-[#1A1A2E] select-all" data-testid="gift-code">{reward.code}</p>
              </>
            )}
            {reward && <p className="text-xs text-gray-400 mt-4">We&apos;ve emailed it to you too.</p>}
            <div className="mt-6"><Link href="/shop" className="text-[#F97316] font-semibold hover:underline">Continue to the shop</Link></div>
          </>
        )}
      </div>
    </main>
  );
}
