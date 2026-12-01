"use client";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BadgeCheck, Loader2 } from 'lucide-react';
import { Stars } from './Stars';
import ReviewForm from './ReviewForm';

const FILTERS = [['all', 'All'], ['newest', 'Newest'], ['5', '5 star'], ['low', '1–2 star']];
const day = (v) => new Date(v).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

// Reviews block of a product page. Loaded live, so a new review shows at once.
// `refreshKey` changes when a popup adds a review; `onSummary` keeps the stars
// at the top of the page in step.
export default function ProductReviews({ productId, refreshKey = 0, onSummary }) {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [writing, setWriting] = useState(false);
  const [thanks, setThanks] = useState('');
  const [version, setVersion] = useState(0);
  const request = useRef(0);

  const load = useCallback(async (offset) => {
    const current = ++request.current;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/reviews?productId=${encodeURIComponent(productId)}&filter=${filter}&offset=${offset}`, { cache: 'no-store' });
      const body = await res.json();
      if (current !== request.current) return; // a newer filter was chosen
      if (!res.ok) throw new Error(body.error);
      setData(body);
      if (body.available) {
        setList((old) => (offset ? [...old, ...body.reviews.filter((r) => !old.some((o) => o.id === r.id))] : body.reviews));
        onSummary?.(body.summary);
      }
    } catch {
      if (current === request.current) setError('Reviews could not be loaded.');
    }
    if (current === request.current) setBusy(false);
  }, [productId, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(0); }, [load, refreshKey, version]);

  // Links to #reviews should work even though the block appears after loading.
  useEffect(() => {
    if (data?.available && window.location.hash === '#reviews') document.getElementById('reviews')?.scrollIntoView();
  }, [data?.available]);

  if (data && !data.available) return null; // not set up yet
  if (!data && !error) return null;
  const summary = data?.summary || { count: 0, average: 0, breakdown: {} };

  return (
    <section id="reviews" className="mt-20 scroll-mt-24" data-testid="product-reviews">
      <h2 className="text-2xl font-bold text-[#1A1A2E] mb-6" style={{ fontFamily: 'Playfair Display, serif' }}>Customer Reviews</h2>

      <div className="bg-white rounded-2xl border border-gray-100 p-6 grid md:grid-cols-3 gap-6 items-center mb-6">
        <div className="text-center md:text-left">
          {summary.count > 0 ? (
            <>
              <p className="text-5xl font-bold text-[#1A1A2E]" data-testid="review-average">{summary.average.toFixed(1)}</p>
              <Stars value={summary.average} className="w-5 h-5" />
              <p className="text-sm text-gray-500 mt-1" data-testid="review-count">{summary.count} review{summary.count === 1 ? '' : 's'}</p>
            </>
          ) : <p className="text-[#4A4A68]">No reviews yet. Be the first to share your thoughts.</p>}
        </div>
        <div className="space-y-1.5" data-testid="review-breakdown">
          {summary.count > 0 && [5, 4, 3, 2, 1].map((star) => {
            const n = summary.breakdown[star] || 0;
            return (
              <div key={star} className="flex items-center gap-2 text-xs text-gray-500">
                <span className="w-10 shrink-0">{star} star</span>
                <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-yellow-400" style={{ width: `${(n / summary.count) * 100}%` }} /></div>
                <span className="w-6 text-right">{n}</span>
              </div>
            );
          })}
        </div>
        <div className="md:text-right">
          <button onClick={() => { setWriting((w) => !w); setThanks(''); }} className="w-full md:w-auto bg-[#1A1A2E] text-white px-6 py-3 rounded-xl font-semibold text-sm hover:bg-[#2A2A4E]" data-testid="write-review">{writing ? 'Cancel' : 'Write a Review'}</button>
        </div>
      </div>

      {writing && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6 max-w-xl">
          <ReviewForm productId={productId} source="product_page" askDetails onSubmitted={(r) => {
            setWriting(false);
            setThanks(r.pending ? 'Thank you! Your review will appear once we have checked it.' : 'Thank you! Your review is now live.');
            setFilter('newest');
            setVersion((v) => v + 1);
          }} />
        </div>
      )}
      {thanks && <p role="status" className="text-sm text-green-700 font-semibold mb-4">{thanks}</p>}

      {summary.count > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {FILTERS.map(([id, label]) => (
            <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id} className={`px-4 py-2 rounded-full text-sm font-medium border ${filter === id ? 'bg-[#F97316] border-[#F97316] text-white' : 'bg-white border-gray-200 text-[#4A4A68] hover:border-[#F97316]'}`} data-testid={`review-filter-${id}`}>{label}</button>
          ))}
        </div>
      )}

      {error && <p className="text-sm text-red-600 mb-3">{error} <button onClick={() => load(0)} className="underline font-semibold">Try again</button></p>}

      <div className="space-y-4">
        {list.map((r) => (
          <article key={r.id} className="bg-white rounded-2xl border border-gray-100 p-5" data-testid="review-item">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-2">
              <Stars value={r.rating} />
              <span className="font-semibold text-sm text-[#1A1A2E]">{r.name}</span>
              {r.verified && <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full" data-testid="verified-badge"><BadgeCheck className="w-3.5 h-3.5" />Verified Purchase</span>}
              <span className="text-xs text-gray-400">{day(r.created_at)}</span>
            </div>
            {r.title && <h3 className="font-bold text-[#1A1A2E] text-sm mb-1 break-words">{r.title}</h3>}
            {r.comment && <p className="text-sm text-[#4A4A68] whitespace-pre-line break-words">{r.comment}</p>}
          </article>
        ))}
      </div>
      {!busy && !error && summary.count > 0 && list.length === 0 && <p className="text-sm text-gray-500">No reviews match this filter.</p>}
      {busy && <div className="flex justify-center py-4"><Loader2 className="w-6 h-6 animate-spin text-[#F97316]" /></div>}
      {!busy && list.length < (data?.matching || 0) && (
        <div className="text-center mt-5">
          <button onClick={() => load(list.length)} className="border border-gray-200 bg-white px-6 py-2.5 rounded-xl font-semibold text-sm text-[#1A1A2E] hover:border-[#F97316]" data-testid="reviews-show-more">Show more</button>
        </div>
      )}
    </section>
  );
}
