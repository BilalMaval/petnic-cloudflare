"use client";
import React, { useEffect, useState } from 'react';
import { CheckCircle, X } from 'lucide-react';
import ReviewForm from './ReviewForm';

// Remember what was already asked, so nobody is nagged twice.
const KEY = 'petnic_review_asked_v1';
const readAsked = () => { try { return JSON.parse(window.localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const remember = (id) => { try { window.localStorage.setItem(KEY, JSON.stringify([...new Set([...readAsked(), id])].slice(-100))); } catch {} };

// Asks for a review after a download or a purchase. `products` is a list of
// { id, name }; the first one not asked about yet is offered. Skippable.
export default function ReviewPopup({ products, sessionId, source, openAfterMs = 0, onSubmitted }) {
  const [product, setProduct] = useState(null);
  const [result, setResult] = useState(null);
  const ids = (products || []).map((p) => p.id).filter(Boolean).join(',');

  useEffect(() => {
    if (!ids) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const asked = readAsked();
      const next = products.find((p) => p.id && !asked.includes(p.id));
      if (!next) return;
      // Stay quiet if reviews aren't set up yet.
      try {
        const res = await fetch(`/api/reviews?productId=${encodeURIComponent(next.id)}`);
        const data = await res.json();
        if (!cancelled && res.ok && data.available) setProduct(next);
      } catch {}
    }, openAfterMs);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [ids, openAfterMs]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { if (product) remember(product.id); setProduct(null); };

  useEffect(() => {
    if (!product) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!product) return null;
  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" data-testid="review-popup">
      <div role="dialog" aria-modal="true" aria-label={`Review ${product.name}`} className="bg-white w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-2xl p-6 text-left relative">
        <button onClick={close} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center hover:bg-gray-200"><X className="w-4 h-4" /></button>
        {result ? (
          <div className="text-center py-4" role="status">
            <CheckCircle className="w-12 h-12 text-green-500 mx-auto mb-3" />
            <p className="font-bold text-[#1A1A2E] mb-1">Thank you!</p>
            <p className="text-sm text-[#4A4A68] mb-4">{result.pending ? 'Your review will appear once we have checked it.' : 'Your review is now live.'}</p>
            <button onClick={close} className="bg-[#1A1A2E] text-white px-6 py-2.5 rounded-xl font-semibold text-sm">Close</button>
          </div>
        ) : (
          <>
            <h2 className="text-xl font-bold text-[#1A1A2E] pr-10" style={{ fontFamily: 'Playfair Display, serif' }}>How would you rate it?</h2>
            <p className="text-sm text-[#4A4A68] mb-4">{product.name}</p>
            <ReviewForm productId={product.id} sessionId={sessionId} source={source} stepped onSubmitted={(data) => { remember(product.id); setResult(data); onSubmitted?.(data); }} />
            <button onClick={close} className="w-full text-sm text-gray-500 hover:text-gray-700 mt-3" data-testid="review-skip">Skip for now</button>
          </>
        )}
      </div>
    </div>
  );
}
