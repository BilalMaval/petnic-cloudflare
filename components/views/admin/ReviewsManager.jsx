"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { AlertCircle, BadgeCheck, Eye, EyeOff, Loader2, Trash2 } from 'lucide-react';
import { Stars } from '@/components/reviews/Stars';

const TABS = [['all', 'All'], ['visible', 'Visible'], ['hidden', 'Hidden']];

export default function ReviewsManager({ token }) {
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/reviews?status=${status}&page=${page}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load reviews');
      setData(body);
    } catch (e) {
      setError(e.message || 'Could not load reviews');
    }
    setLoading(false);
  }, [token, status, page]);

  useEffect(() => { load(); }, [load]);

  const act = async (id, url, options) => {
    setBusyId(id);
    try {
      const res = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) alert(body.error || 'That did not work. Please try again.');
      // Step back if the last row of a page just left the list.
      else if (page > 0 && data.reviews.length === 1) setPage(page - 1);
      else await load();
    } catch {
      alert('Connection error');
    }
    setBusyId('');
  };

  const toggle = (r) => act(r.id, '/api/admin/reviews', { method: 'PATCH', body: JSON.stringify({ id: r.id, approved: !r.approved }) });
  const remove = (r) => {
    if (confirm(`Permanently delete the review by ${r.name}? This cannot be undone. "Hide" keeps it.`)) {
      act(r.id, `/api/reviews?id=${r.id}`, { method: 'DELETE' });
    }
  };

  const pages = data?.pageSize ? Math.ceil((data.matching || 0) / data.pageSize) : 0;

  return (
    <div data-testid="reviews-manager">
      <h2 className="text-2xl font-bold text-[#1A1A2E] mb-2">Reviews</h2>
      {data && !data.setupRequired && <p className="text-sm text-gray-500 mb-5">{data.visible} visible, {data.hidden} hidden or waiting for approval.</p>}

      {data?.setupRequired ? (
        <div className="flex gap-3 bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-sm text-yellow-800"><AlertCircle className="w-5 h-5 shrink-0" />{data.message}</div>
      ) : (
        <>
          <div className="flex gap-2 mb-4">
            {TABS.map(([id, label]) => (
              <button key={id} onClick={() => { setStatus(id); setPage(0); }} className={`px-4 py-2 rounded-lg text-sm font-medium ${status === id ? 'bg-[#F97316] text-white' : 'bg-white border border-gray-200 text-gray-600'}`} data-testid={`admin-reviews-${id}`}>{label}</button>
            ))}
          </div>
          {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
          {loading ? <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-[#F97316]" /></div> : (
            <div className="space-y-3">
              {data?.reviews?.length === 0 && <p className="bg-white rounded-xl border border-gray-100 p-8 text-center text-sm text-gray-500">No reviews here yet.</p>}
              {data?.reviews?.map((r) => (
                <div key={r.id} className="bg-white rounded-xl border border-gray-100 p-4 flex flex-col sm:flex-row gap-4 justify-between" data-testid="admin-review">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <Stars value={r.rating} />
                      <span className="font-semibold text-sm text-[#1A1A2E]">{r.name}</span>
                      {r.verified && <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><BadgeCheck className="w-3.5 h-3.5" />Verified</span>}
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.approved ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'}`}>{r.approved ? 'Visible' : 'Hidden'}</span>
                    </div>
                    <p className="text-xs text-gray-400 mb-2 break-all">
                      {r.products?.slug ? <a href={`/product/${r.products.slug}`} target="_blank" rel="noopener noreferrer" className="text-[#F97316] hover:underline">{r.products.name}</a> : 'Product'}
                      {' · '}{new Date(r.created_at).toLocaleDateString()}{r.email ? ` · ${r.email}` : ''}
                    </p>
                    {r.title && <p className="text-sm font-bold text-[#1A1A2E] break-words">{r.title}</p>}
                    {r.comment && <p className="text-sm text-gray-600 whitespace-pre-line break-words">{r.comment}</p>}
                  </div>
                  <div className="flex sm:flex-col gap-2 shrink-0">
                    <button onClick={() => toggle(r)} disabled={busyId === r.id} className="flex items-center justify-center gap-1.5 border border-gray-200 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50">
                      {r.approved ? <><EyeOff className="w-4 h-4" />Hide</> : <><Eye className="w-4 h-4" />Approve</>}
                    </button>
                    <button onClick={() => remove(r)} disabled={busyId === r.id} className="flex items-center justify-center gap-1.5 border border-red-200 text-red-600 px-3 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"><Trash2 className="w-4 h-4" />Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-center gap-4 mt-5 text-sm">
              <button onClick={() => setPage(page - 1)} disabled={page === 0} className="px-3 py-2 border border-gray-200 rounded-lg disabled:opacity-40">Previous</button>
              <span className="text-gray-500">Page {page + 1} of {pages}</span>
              <button onClick={() => setPage(page + 1)} disabled={page + 1 >= pages} className="px-3 py-2 border border-gray-200 rounded-lg disabled:opacity-40">Next</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
