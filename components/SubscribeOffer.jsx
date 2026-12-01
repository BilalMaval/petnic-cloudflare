"use client";
import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Gift, X } from 'lucide-react';
import SubscribeForm, { SUBSCRIBED_KEY } from './SubscribeForm';

// The subscriber offer: a card that appears after a short delay (or when a
// desktop visitor is about to leave). It sits in a corner / along the bottom
// instead of covering the page, and once closed becomes a small gift button,
// so it never gets in the way of shopping.

const DISMISSED_KEY = 'petnic_offer_dismissed_v1';
const QUIET_DAYS = 7;
// Never interrupt checkout, accounts or the sign-up pages themselves.
const HIDDEN_ON = ['/cart', '/checkout', '/auth', '/account', '/subscribe'];

const read = (k) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { window.localStorage.setItem(k, v); } catch {} };

export default function SubscribeOffer() {
  const pathname = usePathname() || '';
  const hidden = HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const [offer, setOffer] = useState(null);
  const [open, setOpen] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (read(SUBSCRIBED_KEY)) { setFinished(true); return; }
    let cancelled = false;
    fetch('/api/subscribe/offer')
      .then((r) => r.json())
      .then((d) => { if (!cancelled && d.enabled) setOffer(d); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Automatic opening: once, unless closed within the last week.
  useEffect(() => {
    if (!offer || hidden || open) return;
    const dismissed = Number(read(DISMISSED_KEY) || 0);
    if (Date.now() - dismissed < QUIET_DAYS * 24 * 60 * 60 * 1000) return;
    const show = () => { if (!read(SUBSCRIBED_KEY)) setOpen(true); };
    const timer = setTimeout(show, offer.delaySeconds * 1000);
    const onLeave = (e) => { if (e.clientY <= 0) show(); };
    document.addEventListener('mouseout', onLeave);
    return () => { clearTimeout(timer); document.removeEventListener('mouseout', onLeave); };
  }, [offer, hidden, open]);

  const close = useCallback(() => {
    setOpen(false);
    if (read(SUBSCRIBED_KEY)) { setFinished(true); return; }
    write(DISMISSED_KEY, String(Date.now()));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!offer || hidden || finished) return null;

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="fixed bottom-4 left-4 z-40 flex items-center gap-2 bg-[#1A1A2E] text-white pl-4 pr-5 py-3 rounded-full shadow-xl text-sm font-semibold hover:bg-[#2A2A4E]" data-testid="offer-launcher">
        <Gift className="w-5 h-5 text-[#F97316]" />Free gift
      </button>
    );
  }

  return (
    <div role="dialog" aria-label={offer.headline} className="fixed z-50 inset-x-0 bottom-0 sm:inset-x-auto sm:left-4 sm:bottom-4 sm:w-96 max-h-[85vh] overflow-y-auto bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-100" data-testid="offer-popup">
      <div className="bg-gradient-to-r from-[#F97316] to-[#EA6C10] text-white px-6 py-5 rounded-t-2xl relative">
        <button onClick={close} aria-label="Close" className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/30"><X className="w-4 h-4" /></button>
        <Gift className="w-8 h-8 mb-2" />
        <h2 className="text-xl font-bold pr-8" style={{ fontFamily: 'Playfair Display, serif' }}>{offer.headline}</h2>
      </div>
      <div className="px-6 py-5">
        <p className="text-sm text-[#4A4A68] mb-4">{offer.description}</p>
        <SubscribeForm buttonText={offer.buttonText} />
      </div>
    </div>
  );
}
