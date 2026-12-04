"use client";
import React, { useRef, useState } from 'react';
import { FileText, Loader2, Upload, X } from 'lucide-react';
import { supabase } from '@/config/supabase-client';

const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };
const MAX_BYTES = 15 * 1024 * 1024;
const extOf = (name) => String(name || '').split('.').pop().toLowerCase();

// Lets a customer send photos or artwork with an order.
// The file goes straight to private storage; the server then checks it.
//   value / onChange: the list of { id, name, preview } sent so far
//   sessionId: set when adding files to an order that is already paid
export default function OrderUploader({ value = [], onChange, sessionId, productId, max = 5, title = 'Upload your pet photo', hint = 'JPG, PNG, WebP, HEIC or PDF, up to 15 MB each', compact = false }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState('');
  const listRef = useRef(value);
  listRef.current = value;

  const send = async (file) => {
    const type = TYPES[extOf(file.name)];
    if (!type) throw new Error('Please choose a JPG, PNG, WebP, HEIC or PDF file.');
    if (file.size > MAX_BYTES) throw new Error('That file is larger than 15 MB.');
    const post = (body) => fetch('/api/uploads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ ok: r.ok, data: await r.json().catch(() => ({})) }));

    const started = await post({ action: 'start', name: file.name, size: file.size, sessionId, productId });
    if (!started.ok) throw new Error(started.data.error || 'The upload could not start.');
    const { error: storageError } = await supabase.storage.from('order-uploads').uploadToSignedUrl(started.data.path, started.data.token, file, { contentType: type });
    if (storageError) {
      await fetch(`/api/uploads?id=${started.data.id}`, { method: 'DELETE' }).catch(() => {});
      throw new Error('The upload failed. Please check your connection and try again.');
    }
    const done = await post({ action: 'complete', id: started.data.id });
    if (!done.ok) throw new Error(done.data.error || 'We could not use that file.');
    return { id: done.data.id, name: done.data.name || file.name, preview: type.startsWith('image/') && type !== 'image/heic' && type !== 'image/heif' ? URL.createObjectURL(file) : null };
  };

  const pick = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setError('');
    const room = max - listRef.current.length;
    if (room <= 0) { setError(`You can add up to ${max} files.`); return; }
    for (const file of files.slice(0, room)) {
      setBusy((n) => n + 1);
      try {
        const added = await send(file);
        onChange?.([...listRef.current, added]);
      } catch (e) {
        setError(e.message || 'The upload failed.');
      }
      setBusy((n) => n - 1);
    }
    if (inputRef.current) inputRef.current.value = '';
  };

  const remove = async (file) => {
    onChange?.(listRef.current.filter((f) => f.id !== file.id));
    // Orders already paid keep their files; an unused file is deleted.
    if (!sessionId) fetch(`/api/uploads?id=${file.id}`, { method: 'DELETE' }).catch(() => {});
  };

  return (
    <div data-testid="order-uploader">
      <div
        className={`bg-white rounded-xl border-2 border-dashed border-gray-200 text-center hover:border-[#F97316] transition-colors cursor-pointer ${compact ? 'p-4' : 'p-6'}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files); }}
        role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
      >
        <input ref={inputRef} type="file" multiple={max > 1} accept="image/*,.heic,.heif,.pdf,application/pdf" onChange={(e) => pick(e.target.files)} className="hidden" data-testid="file-upload-input" />
        {busy > 0 ? (
          <div className="space-y-2"><Loader2 className="w-8 h-8 text-[#F97316] mx-auto animate-spin" /><p className="font-semibold text-[#1A1A2E]">Uploading…</p></div>
        ) : (
          <div className="space-y-1">
            <Upload className="w-8 h-8 text-gray-400 mx-auto" />
            <p className="font-semibold text-[#1A1A2E]">{value.length ? 'Add another file' : title}</p>
            <p className="text-sm text-gray-500">{hint}</p>
          </div>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-600 mt-2" data-testid="upload-error">{error}</p>}
      {value.length > 0 && (
        <ul className="mt-3 space-y-2" data-testid="upload-list">
          {value.map((f) => (
            <li key={f.id} className="flex items-center gap-3 bg-green-50 rounded-xl p-2">
              {f.preview ? <img src={f.preview} alt="" className="w-12 h-12 rounded-lg object-cover" /> : <span className="w-12 h-12 rounded-lg bg-white flex items-center justify-center"><FileText className="w-5 h-5 text-gray-400" /></span>}
              <span className="flex-1 min-w-0 text-sm font-medium text-green-800 truncate">{f.name}</span>
              {!sessionId && <button type="button" onClick={() => remove(f)} className="p-2 text-gray-400 hover:text-red-500" aria-label={`Remove ${f.name}`}><X className="w-4 h-4" /></button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
