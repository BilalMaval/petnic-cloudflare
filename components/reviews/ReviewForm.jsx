"use client";
import React, { useState } from 'react';
import { Loader2, Star } from 'lucide-react';

const WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
const field = 'w-full px-4 py-3 rounded-xl border border-gray-200 text-sm text-gray-800 outline-none focus:ring-2 focus:ring-[#F97316]';

export function StarPicker({ value, onChange }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div>
      <div className="flex gap-1" role="radiogroup" aria-label="Your rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((s) => (
          <button key={s} type="button" role="radio" aria-checked={value === s} aria-label={`${s} star${s > 1 ? 's' : ''}`} onMouseEnter={() => setHover(s)} onClick={() => onChange(s)} className="p-1 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]" data-testid={`star-${s}`}>
            <Star className={`w-8 h-8 ${s <= shown ? 'text-yellow-400 fill-current' : 'text-gray-300'}`} />
          </button>
        ))}
      </div>
      <p className="text-sm text-gray-500 h-5">{WORDS[shown]}</p>
    </div>
  );
}

// `stepped`: ask for the stars first and show the rest afterwards (popups).
// `askDetails`: the full product page form also has a title and optional email.
export default function ReviewForm({ productId, sessionId, source, stepped = false, askDetails = false, defaultName = '', onSubmitted }) {
  const [form, setForm] = useState({ rating: 0, name: defaultName, title: '', comment: '', email: '', website: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(''); };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.rating) { setError('Choose a star rating'); return; }
    setBusy(true);
    setError('');
    try {
      let token = null;
      try { token = window.localStorage.getItem('user_token'); } catch {}
      const res = await fetch('/api/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...form, productId, sessionId, source }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { onSubmitted?.(data); return; }
      setError(data.error || 'Could not save your review. Please try again.');
    } catch {
      setError('Connection error. Please try again.');
    }
    setBusy(false);
  };

  const showRest = !stepped || form.rating > 0;
  return (
    <form onSubmit={submit} className="space-y-3" data-testid="review-form">
      <StarPicker value={form.rating} onChange={(rating) => set({ rating })} />
      {showRest && (
        <>
          <input value={form.name} onChange={(e) => set({ name: e.target.value })} required maxLength={60} placeholder="Your name" aria-label="Your name" className={field} />
          {askDetails && <input value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={120} placeholder="Title (optional)" aria-label="Review title" className={field} />}
          <textarea value={form.comment} onChange={(e) => set({ comment: e.target.value })} maxLength={2000} rows={askDetails ? 4 : 3} placeholder="Tell others what you think (optional)" aria-label="Your review" className={field} />
          {askDetails && (
            <div>
              <input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} maxLength={200} placeholder="Email (optional, never shown)" aria-label="Email, optional" className={field} />
              <p className="text-xs text-gray-400 mt-1">Your name and review are public. Your email is not.</p>
            </div>
          )}
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => set({ website: e.target.value })} className="absolute -left-[9999px] h-0 w-0 opacity-0" />
        </>
      )}
      {error && <p role="alert" className="text-sm text-red-600" data-testid="review-error">{error}</p>}
      {showRest && (
        <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 bg-[#F97316] text-white py-3 rounded-xl font-bold text-sm hover:bg-[#EA6C10] disabled:opacity-60" data-testid="review-submit">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}Submit review
        </button>
      )}
    </form>
  );
}
