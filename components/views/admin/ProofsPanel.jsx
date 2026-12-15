"use client";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, Loader2, MessageSquare, Send, Trash2, Upload } from 'lucide-react';

const BADGE = {
  draft: ['Not sent yet', 'bg-gray-100 text-gray-600'],
  sent: ['Sent, waiting for customer', 'bg-blue-100 text-blue-700'],
  approved: ['Approved', 'bg-green-100 text-green-700'],
  changes_requested: ['Changes requested', 'bg-amber-100 text-amber-800'],
  superseded: ['Replaced by a newer version', 'bg-gray-100 text-gray-500'],
};
const when = (v) => (v ? new Date(v).toLocaleString() : '');

// A small copy of the artwork with a watermark tiled across it. This is the only
// version the customer ever receives; the clean file stays private.
async function watermarkedPreview(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const size = Math.max(14, Math.round(Math.min(w, h) / 22));
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  const stepX = size * 12, stepY = size * 7;
  ctx.save();
  ctx.translate(w / 2, h / 2); ctx.rotate(-Math.PI / 7);
  const reach = Math.hypot(w, h);
  for (let y = -reach, row = 0; y < reach; y += stepY, row++) {
    for (let x = -reach + (row % 2 ? stepX / 2 : 0); x < reach; x += stepX) {
      ctx.font = `bold ${size}px Arial, sans-serif`;
      ctx.lineWidth = Math.max(2, size / 8); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.fillStyle = 'rgba(255,255,255,0.78)';
      ctx.strokeText('PETNIC STUDIO', x, y); ctx.fillText('PETNIC STUDIO', x, y);
      ctx.font = `bold ${Math.round(size * 0.5)}px Arial, sans-serif`;
      ctx.lineWidth = Math.max(1.5, size / 14);
      ctx.strokeText('PROOF · NOT FOR PRINT', x, y + size * 0.95); ctx.fillText('PROOF · NOT FOR PRINT', x, y + size * 0.95);
    }
  }
  ctx.restore();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
  if (!blob) throw new Error('Could not make the preview');
  return new File([blob], 'preview.jpg', { type: 'image/jpeg' });
}

// Artwork proofs for one order: upload a version, send it, see the decision.
export default function ProofsPanel({ token, orderId, order, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState(null);
  const input = useRef(null);
  const auth = { Authorization: `Bearer ${token}` };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/proofs`, { headers: auth, cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not load the proofs');
      setData(body);
    } catch (e) { setError(e.message); }
  }, [orderId, token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const upload = async (e) => {
    e.preventDefault();
    if (!files.length) return;
    setBusy('upload'); setMessage(null);
    const form = new FormData();
    try {
      for (const f of files) form.append('files', f);
      for (const f of files) form.append('previews', await watermarkedPreview(f));
    } catch {
      setMessage({ error: true, text: 'This image could not be read by the browser. Please use a JPG, PNG or WebP file.' });
      setBusy('');
      return;
    }
    form.append('note', note);
    const res = await fetch(`/api/admin/orders/${orderId}/proofs`, { method: 'POST', headers: auth, body: form });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setMessage({ error: true, text: body.error || 'Upload failed' });
    else { setFiles([]); setNote(''); if (input.current) input.current.value = ''; setMessage({ text: `Version ${body.version} uploaded. Check it, then send it to the customer.` }); await load(); }
    setBusy('');
  };

  const act = async (action, proof) => {
    if (action === 'send' && !window.confirm(`Email proof v${proof.version} to ${order.customer_email}?`)) return;
    if (action === 'delete' && !window.confirm(`Delete draft v${proof.version}?`)) return;
    setBusy(proof.id); setMessage(null);
    const res = await fetch(`/api/admin/orders/${orderId}/proofs`, { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, proofId: proof.id }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setMessage({ error: true, text: body.error || 'That did not work' });
    else setMessage({ text: action === 'send' ? (body.emailed ? 'Proof sent. The customer was emailed.' : 'Proof saved as sent, but the email could not be sent. Copy the link below to the customer.') : 'Draft deleted.' });
    await load();
    onChanged?.();
    setBusy('');
  };

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-[#F97316]" /></div>;
  if (!data.ready) return <p className="text-sm text-amber-700" data-testid="proofs-setup">Run proofs-migration.sql in your Supabase SQL editor to turn on proofs.</p>;

  const proofs = data.proofs;
  const nextVersion = (proofs[0]?.version || 0) + 1;
  const latestChanges = proofs.find((p) => p.status === 'changes_requested' && p.customer_notes);
  const asking = order.status === 'revision_requested';

  return (
    <div className="space-y-4" data-testid="proofs-panel">
      <p className="text-xs text-gray-500">Changes used: <strong>{order.revision_count || 0}</strong> of 2 included. The customer only ever sees the watermarked, low-resolution copy this page makes. The clean file stays here for production.</p>

      {asking && latestChanges && (
        <div className="flex gap-2 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900" data-testid="proof-customer-notes">
          <MessageSquare className="w-4 h-4 mt-0.5 shrink-0" />
          <div><p className="font-semibold">The customer asked for changes to v{latestChanges.version}:</p><p className="whitespace-pre-wrap">{latestChanges.customer_notes}</p></div>
        </div>
      )}

      <form onSubmit={upload} className="border border-dashed border-gray-300 rounded-lg p-3 space-y-2" data-testid="proof-upload-form">
        <p className="text-sm font-semibold text-[#1A1A2E]">Upload version {nextVersion}</p>
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 3))} className="block w-full text-sm" data-testid="proof-files" />
        <p className="text-xs text-gray-500">One image, or up to 3 options for the customer to choose from. JPG, PNG or WebP, up to 25 MB each.</p>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Optional message shown with the proof" className="w-full p-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#F97316]" />
        <button type="submit" disabled={busy === 'upload' || !files.length} className="inline-flex items-center gap-1.5 bg-[#F97316] text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50" data-testid="proof-upload">
          {busy === 'upload' ? <><Loader2 className="w-4 h-4 animate-spin" />Uploading…</> : <><Upload className="w-4 h-4" />Upload as draft</>}
        </button>
      </form>

      {message && <p role="status" className={`text-sm flex items-center gap-1 ${message.error ? 'text-red-600' : 'text-green-700'}`} data-testid="proof-message">{message.error && <AlertCircle className="w-4 h-4" />}{message.text}</p>}

      {proofs.length === 0 ? <p className="text-sm text-gray-500">No proofs yet.</p> : (
        <ul className="space-y-3">
          {proofs.map((p) => (
            <li key={p.id} className="border border-gray-100 rounded-lg p-3" data-testid="proof-version">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="font-bold text-[#1A1A2E]">v{p.version}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${BADGE[p.status]?.[1]}`}>{BADGE[p.status]?.[0] || p.status}</span>
                <span className="text-xs text-gray-400">{p.sent_at ? `Sent ${when(p.sent_at)}` : `Uploaded ${when(p.created_at)}`}{p.decided_at ? ` · decided ${when(p.decided_at)}` : ''}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {p.files.map((f) => (
                  <div key={f.id} className={`rounded-lg overflow-hidden border ${p.chosen_file_id === f.id ? 'border-green-500 ring-2 ring-green-200' : 'border-gray-100'}`}>
                    {f.previewUrl ? <a href={f.previewUrl} target="_blank" rel="noopener noreferrer"><img src={f.previewUrl} alt={f.label || `Proof v${p.version}`} className="w-full h-28 object-cover bg-gray-100" /></a> : <div className="h-28 bg-gray-100" />}
                    <div className="p-1.5 text-xs flex items-center justify-between gap-1">
                      <span className="truncate text-gray-600">{f.label || 'Proof'}{p.chosen_file_id === f.id ? ' ✓' : ''}</span>
                      {f.hiresUrl && <a href={f.hiresUrl} title="Download the clean hi-res file" className="text-[#F97316]"><Download className="w-3.5 h-3.5" /></a>}
                    </div>
                  </div>
                ))}
              </div>
              {p.note && <p className="text-xs text-gray-500 mt-2">Your message: {p.note}</p>}
              {p.customer_notes && p.status !== 'sent' && <p className="text-xs text-amber-800 mt-1 whitespace-pre-wrap">Customer: {p.customer_notes}</p>}
              {p.link && <p className="text-xs text-gray-400 mt-1 break-all">Customer link: {p.link}</p>}
              {p.status === 'draft' && (
                <div className="flex gap-2 mt-2">
                  <button disabled={busy === p.id} onClick={() => act('send', p)} className="inline-flex items-center gap-1.5 bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50" data-testid="proof-send"><Send className="w-3.5 h-3.5" />Send proof to customer</button>
                  <button disabled={busy === p.id} onClick={() => act('delete', p)} className="inline-flex items-center gap-1.5 border border-red-200 text-red-600 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" />Delete draft</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
