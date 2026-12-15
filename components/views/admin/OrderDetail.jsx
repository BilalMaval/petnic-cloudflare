"use client";
import React, { useState, useEffect, useCallback } from 'react';
import { AlertCircle, CheckCircle2, Copy, Download, ExternalLink, FileText, Loader2, RefreshCw, Truck, X, XCircle } from 'lucide-react';
import { STATUSES as ORDER_STATUSES, STATUS_LABELS, usesProofFlow } from '@/lib/order-statuses';
import ProofsPanel from './ProofsPanel';

const STATUSES = ORDER_STATUSES.map((v) => [v, STATUS_LABELS[v]]);
const MIN_SIDE = 1500; // pixels on the short side that print well at 11x14
const CARRIERS = [['', 'Choose carrier'], ['usps', 'USPS'], ['ups', 'UPS'], ['fedex', 'FedEx'], ['dhl', 'DHL'], ['royalmail', 'Royal Mail'], ['canadapost', 'Canada Post'], ['other', 'Other']];
const field = 'w-full p-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#F97316] bg-white';
const when = (v) => (v ? new Date(v).toLocaleString() : '');

function Section({ title, children, right }) {
  return (
    <section className="bg-white rounded-xl border border-gray-100 p-4">
      <div className="flex items-center justify-between mb-3"><h3 className="font-bold text-[#1A1A2E] text-sm uppercase tracking-wide">{title}</h3>{right}</div>
      {children}
    </section>
  );
}

// One order: checks, customer, files, fulfillment and history.
export default function OrderDetail({ token, orderId, onClose, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [busyFile, setBusyFile] = useState('');
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, { headers: auth, cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load the order');
      setData(body);
      // Keep what the admin is typing, but always show the order's real status
      // (it also changes by itself: photo approved, proof sent, customer decides).
      setForm((f) => f ? { ...f, status: body.order.status } : {
        status: body.order.status, carrier: body.order.carrier || '', trackingNumber: body.order.tracking_number || '',
        trackingUrl: '', internalNote: body.order.internal_note || '', notify: true,
      });
    } catch (e) {
      setError(e.message);
    }
  }, [orderId, token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patch = async (body) => {
    const res = await fetch(`/api/admin/orders/${orderId}`, { method: 'PATCH', headers: auth, body: JSON.stringify(body) });
    return { ok: res.ok, body: await res.json().catch(() => ({})) };
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const r = await patch({ status: form.status, carrier: form.carrier, trackingNumber: form.trackingNumber, trackingUrl: form.trackingUrl, internalNote: form.internalNote, notify: form.notify });
    if (!r.ok) setMessage({ error: true, text: r.body.error || 'Could not save' });
    else {
      const sent = r.body.emailed;
      setMessage({ text: r.body.changed === false ? 'Nothing changed.' : `Saved.${sent === true ? ' The customer was emailed.' : sent === false ? ' The email could not be sent.' : ''}` });
      await load();
      onChanged?.();
    }
    setSaving(false);
  };

  const reviewFile = async (file, review) => {
    let note = '';
    let notify = false;
    if (review === 'needs_new') {
      note = window.prompt('Tell the customer what is wrong with the photo (optional):', 'Please send a clearer, well-lit photo of your pet.');
      if (note === null) return;
      notify = !!data.order.customer_email && window.confirm('Email the customer a link to upload a new photo?');
    }
    setBusyFile(file.id);
    const r = await patch({ action: 'review_file', fileId: file.id, review, note, notify });
    if (!r.ok) alert(r.body.error || 'Could not save');
    await load();
    onChanged?.();
    setBusyFile('');
  };

  const refresh = async () => {
    setMessage(null);
    const r = await patch({ action: 'refresh_provider' });
    setMessage({ error: !r.ok, text: !r.ok ? (r.body.error || 'Failed') : r.body.updated ? 'Name and address updated from the payment provider.' : r.body.message });
    await load();
    onChanged?.();
  };

  const copy = (text) => navigator.clipboard?.writeText(text).catch(() => {});
  const o = data?.order;
  const a = o?.shipping_address;
  const addressText = a ? [a.name || o.customer_name, a.line1, a.line2, [a.city, a.state, a.postal_code].filter(Boolean).join(', '), a.country].filter(Boolean).join('\n') : '';
  const items = o?.items || [];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose} data-testid="order-detail">
      <div role="dialog" aria-modal="true" aria-label="Order details" className="bg-gray-50 w-full max-w-3xl h-full overflow-y-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-2xl font-bold text-[#1A1A2E]" style={{ fontFamily: 'Playfair Display, serif' }}>{o ? `Order ${o.order_id}` : 'Order'}</h2>
            {o && <p className="text-sm text-gray-500">{when(o.created_at)} · ${Number(o.total).toFixed(2)}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-white border border-gray-200 flex items-center justify-center"><X className="w-4 h-4" /></button>
        </div>

        {error && <p className="text-red-600 text-sm">{error}</p>}
        {!data && !error && <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-[#F97316]" /></div>}

        {data && (
          <>
            <Section title="Order check">
              <ul className="space-y-1.5" data-testid="order-checks">
                {data.checks.map((c) => (
                  <li key={c.key} className={`flex items-start gap-2 text-sm ${c.ok ? 'text-gray-700' : 'text-red-700 font-medium'}`}>
                    {c.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 shrink-0" /> : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}{c.label}
                  </li>
                ))}
              </ul>
              {data.payment && (
                <p className="text-xs text-gray-400 mt-3 break-all">
                  {data.payment.provider} reference {data.payment.reference}
                  {data.payment.coupon ? ` · coupon ${data.payment.coupon.code} (−$${Number(data.payment.coupon.discount).toFixed(2)})` : ''}
                  {data.payment.paypal?.fee ? ` · PayPal fee $${data.payment.paypal.fee}, net $${data.payment.paypal.net}` : ''}
                </p>
              )}
            </Section>

            <Section title="Customer" right={!a?.line1 && !o.is_digital && o.payment_session_id && !o.payment_session_id.startsWith('free_') ? (
              <button onClick={refresh} className="flex items-center gap-1 text-xs font-semibold text-[#F97316]" data-testid="refresh-provider"><RefreshCw className="w-3.5 h-3.5" />Get address from payment provider</button>
            ) : null}>
              <div className="grid sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="font-semibold text-[#1A1A2E]">{o.customer_name || 'Name not on file'}</p>
                  <p className="text-gray-600 break-all">{o.customer_email || 'No email'}</p>
                </div>
                <div>
                  {a?.line1 ? (
                    <>
                      <pre className="font-sans whitespace-pre-wrap text-gray-700" data-testid="order-address">{addressText}</pre>
                      <button onClick={() => copy(addressText)} className="mt-1 inline-flex items-center gap-1 text-xs text-gray-500 hover:text-[#F97316]"><Copy className="w-3 h-3" />Copy address</button>
                    </>
                  ) : <p className="text-gray-500">{o.is_digital ? 'Digital order, no shipping needed.' : 'No shipping address on file.'}</p>}
                </div>
              </div>
            </Section>

            <Section title="Items">
              <ul className="space-y-2 text-sm">
                {(items.length ? items : [{ product_name: o.product_name, quantity: o.quantity }]).map((i, index) => (
                  <li key={index} className="border border-gray-100 rounded-lg p-3">
                    <p className="font-semibold text-[#1A1A2E]">{i.product_name} × {i.quantity}</p>
                    {i.design_name && <p className="text-purple-600 text-xs">Style: {i.design_name}</p>}
                    {(i.variation_options || []).length > 0 && <p className="text-gray-500 text-xs">{i.variation_options.join(', ')}</p>}
                    {i.custom?.pet_description && <p className="text-gray-600 text-xs mt-1">Pet: {i.custom.pet_description}</p>}
                  </li>
                ))}
              </ul>
            </Section>

            <Section title={`Customer files (${data.files.length})`}>
              {data.files.length === 0 ? (
                <p className="text-sm text-gray-500" data-testid="no-files">{o.wants_photo ? 'The customer has not sent a photo yet. They were asked to by email and on their order page.' : 'No files with this order.'}</p>
              ) : (
                <div className="grid sm:grid-cols-2 gap-3">
                  {data.files.map((f) => (
                    <div key={f.id} className="border border-gray-100 rounded-lg overflow-hidden" data-testid="order-file">
                      {f.mime_type?.startsWith('image/') && f.mime_type !== 'image/heic' && f.viewUrl ? (
                        <a href={f.viewUrl} target="_blank" rel="noopener noreferrer"><img src={f.viewUrl} alt={f.original_name} className="w-full h-44 object-cover bg-gray-100" /></a>
                      ) : <div className="h-44 bg-gray-100 flex flex-col items-center justify-center text-gray-400"><FileText className="w-10 h-10" /><span className="text-xs mt-1">{f.mime_type === 'application/pdf' ? 'PDF' : 'Preview not available'}</span></div>}
                      <div className="p-3 space-y-2">
                        <p className="text-sm font-medium text-[#1A1A2E] break-all">{f.original_name}</p>
                        {f.width && f.height && Math.min(f.width, f.height) < MIN_SIDE && <p className="text-xs font-semibold text-amber-700 bg-amber-50 rounded px-2 py-1" data-testid="low-res">Low resolution: {f.width}×{f.height} px (about {MIN_SIDE} px on the short side prints best)</p>}
                        <p className="text-xs text-gray-400">{f.width && f.height ? `${f.width}×${f.height} px · ` : ''}{f.size_bytes ? `${(f.size_bytes / 1048576).toFixed(1)} MB` : ''} {f.review_status === 'approved' ? '· Approved' : f.review_status === 'needs_new' ? '· New photo requested' : '· Not checked'}</p>
                        {f.admin_note && <p className="text-xs text-red-600">{f.admin_note}</p>}
                        <div className="flex flex-wrap gap-2">
                          {f.downloadUrl && <a href={f.downloadUrl} className="flex items-center gap-1 border border-gray-200 px-2.5 py-1.5 rounded-lg text-xs font-semibold"><Download className="w-3.5 h-3.5" />Download</a>}
                          <button disabled={busyFile === f.id} onClick={() => reviewFile(f, 'approved')} className="border border-green-200 text-green-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50">Approve</button>
                          <button disabled={busyFile === f.id} onClick={() => reviewFile(f, 'needs_new')} className="border border-red-200 text-red-600 px-2.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50">Needs new photo</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Section>

            {(usesProofFlow(o) || o.wants_photo || o.revision_count > 0) && (
              <Section title="Artwork / Proofs">
                <ProofsPanel token={token} orderId={orderId} order={o} onChanged={() => { load(); onChanged?.(); }} />
              </Section>
            )}

            <Section title="Fulfillment">
              <form onSubmit={save} className="space-y-3" data-testid="fulfillment-form">
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="text-sm font-medium text-gray-600">Status
                    <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={`${field} mt-1`} data-testid="fulfillment-status">{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  </label>
                  <label className="text-sm font-medium text-gray-600">Carrier
                    <select value={form.carrier} onChange={(e) => setForm({ ...form, carrier: e.target.value })} className={`${field} mt-1`}>{CARRIERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  </label>
                  <label className="text-sm font-medium text-gray-600">Tracking number
                    <input value={form.trackingNumber} maxLength={60} onChange={(e) => setForm({ ...form, trackingNumber: e.target.value })} className={`${field} mt-1`} data-testid="fulfillment-tracking" />
                  </label>
                  <label className="text-sm font-medium text-gray-600">Tracking link (only if you need your own)
                    <input value={form.trackingUrl} maxLength={500} placeholder="https://" onChange={(e) => setForm({ ...form, trackingUrl: e.target.value })} className={`${field} mt-1`} />
                  </label>
                </div>
                {o.tracking_url && <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 font-semibold"><Truck className="w-3.5 h-3.5" />Current tracking link<ExternalLink className="w-3 h-3" /></a>}
                <label className="block text-sm font-medium text-gray-600">Internal note (customers never see this)
                  <textarea value={form.internalNote} rows={2} maxLength={2000} onChange={(e) => setForm({ ...form, internalNote: e.target.value })} className={`${field} mt-1`} />
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-600"><input type="checkbox" checked={form.notify} onChange={(e) => setForm({ ...form, notify: e.target.checked })} className="w-4 h-4 accent-[#F97316]" />Email the customer when I mark it as shipped</label>
                {message && <p role="status" className={`text-sm flex items-center gap-1 ${message.error ? 'text-red-600' : 'text-green-700'}`}>{message.error && <AlertCircle className="w-4 h-4" />}{message.text}</p>}
                <button type="submit" disabled={saving} className="bg-[#F97316] text-white px-6 py-2.5 rounded-lg font-semibold text-sm hover:bg-[#EA6C10] disabled:opacity-60" data-testid="fulfillment-save">{saving ? 'Saving…' : 'Save'}</button>
              </form>
            </Section>

            <Section title="History">
              {data.events.length === 0 ? <p className="text-sm text-gray-500">No history yet.</p> : (
                <ol className="space-y-2" data-testid="order-history">
                  {data.events.map((ev) => (
                    <li key={ev.id} className="text-sm border-l-2 border-gray-200 pl-3">
                      <p className="text-gray-800">{ev.message}</p>
                      <p className="text-xs text-gray-400">{when(ev.created_at)} · {ev.actor}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
