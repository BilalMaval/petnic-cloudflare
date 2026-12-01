"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { AlertCircle, Download, Loader2, Search, Trash2 } from 'lucide-react';

const input = 'w-full p-3 border border-gray-200 rounded-lg outline-none text-sm focus:ring-2 focus:ring-[#F97316]';
const STATUS_STYLE = { confirmed: 'bg-green-100 text-green-700', pending: 'bg-yellow-100 text-yellow-700', unsubscribed: 'bg-gray-100 text-gray-500' };
const toForm = (o) => ({
  isEnabled: o.is_enabled, rewardType: o.reward_type, productId: o.product_id || '', couponCode: o.coupon_code || '',
  headline: o.headline, description: o.description, buttonText: o.button_text, delaySeconds: o.delay_seconds,
});
const day = (v) => (v ? new Date(v).toLocaleDateString() : '–');

// Spreadsheet programs treat cells starting with = + - @ as formulas.
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export default function SubscribersManager({ token }) {
  const [form, setForm] = useState(null);
  const [choices, setChoices] = useState({ products: [], coupons: [] });
  const [rows, setRows] = useState([]);
  const [setupMessage, setSetupMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    const headers = { Authorization: `Bearer ${token}` };
    try {
      const [offerRes, listRes] = await Promise.all([
        fetch('/api/admin/subscriber-offer', { headers }),
        fetch('/api/admin/subscribers', { headers }),
      ]);
      const offer = await offerRes.json();
      const list = await listRes.json();
      if (offer.setupRequired) setSetupMessage(offer.message);
      else if (!offerRes.ok || !listRes.ok) setMessage({ error: true, text: offer.error || list.error || 'Could not load subscribers' });
      else {
        setForm(toForm(offer.offer));
        setChoices({ products: offer.products, coupons: offer.coupons });
        setRows(list.subscribers || []);
      }
    } catch {
      setMessage({ error: true, text: 'Could not load subscribers' });
    }
    setLoading(false);
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setMessage(null); };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/subscriber-offer', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, delaySeconds: Number(form.delaySeconds) }),
      });
      const data = await res.json();
      if (!res.ok) setMessage({ error: true, text: data.error || 'Could not save' });
      else {
        setForm(toForm(data.offer));
        setMessage({ text: data.offer.is_enabled ? 'Saved. The offer is live on your website.' : 'Saved. The offer is switched off.' });
      }
    } catch {
      setMessage({ error: true, text: 'Connection error' });
    }
    setSaving(false);
  };

  const remove = async (row) => {
    if (!confirm(`Permanently delete ${row.email}? Their gift link will stop working.`)) return;
    const res = await fetch(`/api/admin/subscribers?id=${row.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) setRows((r) => r.filter((x) => x.id !== row.id));
    else alert((await res.json().catch(() => ({}))).error || 'Could not delete');
  };

  const shown = rows.filter((r) => (filter === 'all' || r.status === filter) && r.email.includes(search.trim().toLowerCase()));
  const count = (s) => rows.filter((r) => r.status === s).length;

  const exportCsv = () => {
    const header = ['email', 'status', 'source', 'signed_up', 'confirmed', 'downloads'];
    const lines = shown.map((r) => [r.email, r.status, r.source, r.created_at, r.confirmed_at, r.download_count].map(csvCell).join(','));
    const url = URL.createObjectURL(new Blob([[header.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'subscribers.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-[#F97316]" /></div>;

  return (
    <div data-testid="subscribers-manager">
      <h2 className="text-2xl font-bold text-[#1A1A2E] mb-6">Subscribers</h2>

      {setupMessage && (
        <div className="flex gap-3 bg-yellow-50 border border-yellow-200 rounded-xl p-4 text-sm text-yellow-800">
          <AlertCircle className="w-5 h-5 shrink-0" />{setupMessage}
        </div>
      )}
      {!setupMessage && !form && <p className="text-sm text-red-600">{message?.text}</p>}

      {form && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {[['Total', rows.length], ['Confirmed', count('confirmed')], ['Waiting to confirm', count('pending')], ['Unsubscribed', count('unsubscribed')]].map(([label, n]) => (
              <div key={label} className="bg-white rounded-xl border border-gray-100 p-4"><p className="text-2xl font-bold text-[#1A1A2E]">{n}</p><p className="text-sm text-gray-500">{label}</p></div>
            ))}
          </div>

          <form onSubmit={save} className="bg-white rounded-xl border border-gray-100 p-6 mb-8 space-y-4" data-testid="offer-form">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-semibold text-[#1A1A2E]">Website offer</h3>
                <p className="text-sm text-gray-500">Visitors confirm their email, then receive the reward. One per email address.</p>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium shrink-0 cursor-pointer">
                <input type="checkbox" checked={form.isEnabled} onChange={(e) => set({ isEnabled: e.target.checked })} className="w-5 h-5 accent-[#F97316]" />
                Show on website
              </label>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <label className="text-sm font-medium text-gray-600">Reward
                <select value={form.rewardType} onChange={(e) => set({ rewardType: e.target.value })} className={`${input} mt-1`}>
                  <option value="free_product">Free digital product</option>
                  <option value="coupon">Discount coupon</option>
                </select>
              </label>
              {form.rewardType === 'free_product' ? (
                <label className="text-sm font-medium text-gray-600">Free product
                  <select value={form.productId} onChange={(e) => set({ productId: e.target.value })} className={`${input} mt-1`}>
                    <option value="">Choose a product…</option>
                    {choices.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <span className="block text-xs text-gray-400 font-normal mt-1">{choices.products.length ? 'Only products with an uploaded download file are listed.' : 'No product has a download file yet. Upload one in Products first.'}</span>
                </label>
              ) : (
                <label className="text-sm font-medium text-gray-600">Coupon
                  <select value={form.couponCode} onChange={(e) => set({ couponCode: e.target.value })} className={`${input} mt-1`}>
                    <option value="">Choose a coupon…</option>
                    {choices.coupons.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <span className="block text-xs text-gray-400 font-normal mt-1">Tip: set &quot;uses per customer&quot; to 1 in Coupons.</span>
                </label>
              )}
              <label className="text-sm font-medium text-gray-600">Headline
                <input value={form.headline} maxLength={80} onChange={(e) => set({ headline: e.target.value })} className={`${input} mt-1`} required />
              </label>
              <label className="text-sm font-medium text-gray-600">Button text
                <input value={form.buttonText} maxLength={40} onChange={(e) => set({ buttonText: e.target.value })} className={`${input} mt-1`} required />
              </label>
              <label className="text-sm font-medium text-gray-600 md:col-span-2">Description
                <textarea value={form.description} maxLength={240} rows={2} onChange={(e) => set({ description: e.target.value })} className={`${input} mt-1`} required />
              </label>
              <label className="text-sm font-medium text-gray-600">Show after (seconds)
                <input type="number" min={3} max={300} value={form.delaySeconds} onChange={(e) => set({ delaySeconds: e.target.value })} className={`${input} mt-1`} required />
              </label>
            </div>

            {message && <p role="status" className={`text-sm ${message.error ? 'text-red-600' : 'text-green-700'}`}>{message.text}</p>}
            <button type="submit" disabled={saving} className="bg-[#F97316] text-white px-6 py-2.5 rounded-lg font-semibold text-sm hover:bg-[#EA6C10] disabled:opacity-60">{saving ? 'Saving…' : 'Save offer'}</button>
          </form>

          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email" className={`${input} pl-9`} />
            </div>
            <select value={filter} onChange={(e) => setFilter(e.target.value)} className={`${input} sm:w-48`}>
              <option value="all">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Waiting to confirm</option>
              <option value="unsubscribed">Unsubscribed</option>
            </select>
            <button onClick={exportCsv} disabled={!shown.length} className="flex items-center justify-center gap-2 border border-gray-200 bg-white px-4 py-2.5 rounded-lg text-sm font-semibold disabled:opacity-50"><Download className="w-4 h-4" />Export CSV</button>
          </div>
          <p className="text-xs text-gray-400 mb-3">Only email people marked Confirmed.</p>

          <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto">
            {shown.length === 0 ? <p className="p-8 text-center text-gray-500 text-sm">No subscribers found.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="bg-gray-50 text-gray-500 text-left">
                  {['Email', 'Status', 'Source', 'Signed up', 'Confirmed', 'Downloads', ''].map((h) => <th key={h} className="py-3 px-4 font-medium">{h}</th>)}
                </tr></thead>
                <tbody>
                  {shown.slice(0, 500).map((r) => (
                    <tr key={r.id} className="border-t border-gray-50">
                      <td className="py-3 px-4 break-all">{r.email}</td>
                      <td className="py-3 px-4"><span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS_STYLE[r.status]}`}>{r.status}</span></td>
                      <td className="py-3 px-4 text-gray-500">{r.source || '–'}</td>
                      <td className="py-3 px-4 text-gray-500">{day(r.created_at)}</td>
                      <td className="py-3 px-4 text-gray-500">{day(r.confirmed_at)}</td>
                      <td className="py-3 px-4 text-gray-500">{r.download_count}</td>
                      <td className="py-3 px-4 text-right"><button onClick={() => remove(r)} aria-label={`Delete ${r.email}`} className="text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {shown.length > 500 && <p className="text-xs text-gray-400 mt-2">Showing the newest 500 of {shown.length}. Export CSV for the full list.</p>}
        </>
      )}
    </div>
  );
}
