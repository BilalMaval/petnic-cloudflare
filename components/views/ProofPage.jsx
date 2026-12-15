"use client";
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, MessageSquare, ShieldCheck } from 'lucide-react';

// The page behind the "Review my proof" link in the customer's email.
export default function ProofPage({ token }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('');          // '' | 'changes'
  const [confirm, setConfirm] = useState(false);
  const [chosen, setChosen] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState('');          // 'approved' | 'changes'

  useEffect(() => {
    let live = true;
    fetch(`/api/proof/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
      .then(({ ok, body }) => { if (!live) return; if (!ok) setError(body.error || 'This proof link is not valid.'); else setData(body); })
      .catch(() => live && setError('Connection error. Please reload the page.'));
    return () => { live = false; };
  }, [token]);

  const decide = async (payload, result) => {
    setBusy(true);
    setProblem('');
    try {
      const res = await fetch(`/api/proof/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setProblem(body.error || 'Something went wrong. Please try again.');
      else setDone(result);
    } catch {
      setProblem('Connection error. Please try again.');
    }
    setBusy(false);
  };

  const wrap = (children) => (
    <main className="min-h-screen bg-[#FAFAFA] pt-28 pb-16 px-4" data-testid="proof-page">
      <div className="max-w-3xl mx-auto">{children}</div>
    </main>
  );

  if (error) return wrap(<div className="bg-white rounded-2xl border border-gray-100 p-8 text-center"><h1 className="text-2xl font-bold text-[#1A1A2E] mb-2" style={{ fontFamily: 'Playfair Display, serif' }}>We can&apos;t open this proof</h1><p className="text-[#4A4A68] mb-4" data-testid="proof-error">{error}</p><Link href="/contact" className="text-[#F97316] font-semibold">Contact us</Link></div>);
  if (!data) return wrap(<div className="flex justify-center py-24"><Loader2 className="w-8 h-8 animate-spin text-[#F97316]" /></div>);

  const multiple = data.files.length > 1;
  const open = data.status === 'sent' && !done;
  const canAskChanges = data.revisionsLeft > 0;
  const state = done || data.status;
  const heading = {
    approved: 'Thank you, your artwork is approved',
    changes: 'Thank you, we got your notes',
    changes_requested: 'We are working on your changes',
    superseded: 'A newer version of your proof is ready',
  }[state];
  const message = {
    approved: 'Your order is going to production. We will email you the tracking details as soon as it ships.',
    changes: 'Your new version will be ready within 24–48 hours. We will email you as soon as it is.',
    changes_requested: 'Your notes were received. We will email you when the new version is ready.',
    superseded: data.latestUrl ? 'This version has been replaced.' : 'Please use the latest link in your email.',
  }[state];

  return wrap(
    <>
      <div className="text-center mb-6">
        <p className="text-sm text-gray-500">Order <span className="font-mono font-semibold text-[#1A1A2E]">{data.orderNumber}</span> · Proof version {data.version}</p>
        <h1 className="text-3xl font-bold text-[#1A1A2E] mt-1" style={{ fontFamily: 'Playfair Display, serif' }}>{open ? `${data.customerName ? `${data.customerName}, here` : 'Here'} is your proof` : heading}</h1>
        {open && <p className="text-[#4A4A68] mt-2 flex items-center justify-center gap-2"><ShieldCheck className="w-4 h-4 text-green-600" />Nothing is printed until you approve it.</p>}
      </div>

      {!open && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-6 text-center" role="status" data-testid="proof-state">
          {(state === 'approved' || state === 'changes') && <CheckCircle2 className="w-10 h-10 text-green-600 mx-auto mb-2" />}
          <p className="text-[#4A4A68]">{message}</p>
          {state === 'superseded' && data.latestUrl && <a href={data.latestUrl} className="inline-block mt-3 bg-[#F97316] text-white font-semibold px-6 py-3 rounded-lg">See the latest version</a>}
          {state === 'changes_requested' && data.customerNotes && <p className="mt-3 text-sm text-left bg-[#FFF7ED] rounded-lg p-3 whitespace-pre-wrap">{data.customerNotes}</p>}
        </div>
      )}

      {data.note && <p className="bg-[#FFF7ED] rounded-xl p-4 text-[#4A4A68] mb-6 whitespace-pre-wrap" data-testid="proof-note">{data.note}</p>}

      <div className={`grid gap-4 mb-6 ${multiple ? 'sm:grid-cols-2' : ''}`}>
        {data.files.map((f) => (
          <label key={f.id} className={`block bg-white rounded-2xl border-2 p-3 ${multiple && open ? 'cursor-pointer' : ''} ${multiple && chosen === f.id ? 'border-[#F97316]' : 'border-gray-100'}`}>
            {f.previewUrl && <img src={f.previewUrl} alt={f.label || 'Your artwork proof'} draggable={false} className="w-full rounded-lg bg-gray-100" data-testid="proof-image" />}
            {multiple && (
              <span className="flex items-center gap-2 mt-3 font-semibold text-[#1A1A2E]">
                {open && <input type="radio" name="option" value={f.id} checked={chosen === f.id} onChange={() => setChosen(f.id)} className="w-4 h-4 accent-[#F97316]" data-testid="proof-option" />}
                {f.label}{!open && data.chosenFileId === f.id ? ' (chosen)' : ''}
              </span>
            )}
          </label>
        ))}
      </div>
      {open && <p className="text-xs text-gray-400 text-center -mt-3 mb-6">This preview has a watermark and a lower resolution. Your finished product will not.</p>}

      {open && (
        <div className="bg-white rounded-2xl border border-gray-100 p-6 space-y-4">
          {mode !== 'changes' ? (
            <>
              <label className="flex items-start gap-3 text-[#1A1A2E]">
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="w-5 h-5 mt-0.5 accent-[#F97316]" data-testid="proof-confirm" />
                <span>I confirm the spelling, my pet&apos;s name and the colors are correct.</span>
              </label>
              {multiple && !chosen && <p className="text-sm text-gray-500">Choose the option you like best above.</p>}
              {problem && <p className="text-sm text-red-600" role="alert" data-testid="proof-problem">{problem}</p>}
              <div className="flex flex-wrap gap-3">
                <button disabled={busy || !confirm || (multiple && !chosen)} onClick={() => decide({ action: 'approve', confirm: true, fileId: chosen || undefined }, 'approved')} className="bg-[#F97316] text-white font-semibold px-6 py-3 rounded-lg hover:bg-[#EA6C10] disabled:opacity-50" data-testid="proof-approve">{busy ? 'Saving…' : 'Approve this artwork'}</button>
                <button disabled={busy} onClick={() => { setMode('changes'); setProblem(''); }} className="border border-gray-300 text-[#1A1A2E] font-semibold px-6 py-3 rounded-lg hover:border-[#F97316]" data-testid="proof-changes-open"><MessageSquare className="w-4 h-4 inline mr-1.5" />Request changes</button>
              </div>
              <p className="text-xs text-gray-500">{canAskChanges ? `${data.revisionsLeft} of ${data.freeRevisions} rounds of changes left, included in your order.` : 'The included rounds of changes have been used. Email info@petnicstudio.com if you need more.'}</p>
            </>
          ) : (
            <>
              {canAskChanges ? (
                <>
                  <label className="block font-semibold text-[#1A1A2E]">What would you like changed?
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={5} maxLength={1500} placeholder="For example: please fix the spelling of the name, make the background lighter…" className="w-full mt-2 p-3 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#F97316] font-normal" data-testid="proof-notes" />
                  </label>
                  {problem && <p className="text-sm text-red-600" role="alert" data-testid="proof-problem">{problem}</p>}
                  <div className="flex flex-wrap gap-3">
                    <button disabled={busy || notes.trim().length < 5} onClick={() => decide({ action: 'changes', notes }, 'changes')} className="bg-[#F97316] text-white font-semibold px-6 py-3 rounded-lg hover:bg-[#EA6C10] disabled:opacity-50" data-testid="proof-changes-send">{busy ? 'Sending…' : 'Send my changes'}</button>
                    <button disabled={busy} onClick={() => setMode('')} className="text-[#4A4A68] font-semibold px-4 py-3">Back</button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[#4A4A68]" data-testid="proof-no-revisions">The {data.freeRevisions} rounds of changes included with your order have been used. Please email <a className="text-[#F97316] font-semibold" href="mailto:info@petnicstudio.com">info@petnicstudio.com</a> and we will help.</p>
                  <button onClick={() => setMode('')} className="text-[#4A4A68] font-semibold">Back</button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
