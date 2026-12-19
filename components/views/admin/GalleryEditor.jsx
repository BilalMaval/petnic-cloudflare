"use client";
import React, { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Film, Image as ImageIcon, Link2, Loader2, Play, Plus, X } from 'lucide-react';
import { supabase } from '@/config/supabase-client';
import { uploadAdminFile } from '@/lib/admin-upload';
import { MAX_VIDEO_MB, mediaOf } from '@/lib/media';

const THEMES = {
  blue: { box: 'bg-blue-50', title: 'text-blue-800', border: 'border-blue-200', add: 'border-blue-300 hover:border-blue-500 hover:bg-blue-100', icon: 'text-blue-500', hint: 'text-blue-600' },
  orange: { box: 'bg-orange-50', title: 'text-orange-800', border: 'border-orange-200', add: 'border-orange-300 hover:border-orange-500 hover:bg-orange-100', icon: 'text-orange-500', hint: 'text-orange-600' },
  green: { box: 'bg-green-50', title: 'text-green-800', border: 'border-green-200', add: 'border-green-300 hover:border-green-500 hover:bg-green-100', icon: 'text-green-500', hint: 'text-green-600' },
};

// The product's extra photos and videos, in the order customers see them.
// `urls` is the list; `onChange(list)` receives the new one.
export default function GalleryEditor({ urls = [], onChange, token, theme = 'orange', description }) {
  const t = THEMES[theme] || THEMES.orange;
  const [busy, setBusy] = useState('');       // '' | 'image' | 'video'
  const [progress, setProgress] = useState('');
  const [link, setLink] = useState(null);     // null = closed, string = the field's text
  const [problem, setProblem] = useState('');
  const videoInput = useRef(null);

  const add = (url) => onChange([...(urls || []), url]);
  const remove = (i) => onChange(urls.filter((_, idx) => idx !== i));
  const move = (i, by) => {
    const j = i + by;
    if (j < 0 || j >= urls.length) return;
    const next = [...urls];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  const addImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('image'); setProblem('');
    const url = await uploadAdminFile(file, token);
    if (url) add(url);
    setBusy('');
  };

  const addVideoFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProblem('');
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const call = async (body) => { const r = await fetch('/api/admin/product-media', { method: 'POST', headers: auth, body: JSON.stringify(body) }); return { ok: r.ok, data: await r.json().catch(() => ({})) }; };
    setBusy('video'); setProgress('Preparing…');
    try {
      const started = await call({ action: 'start', name: file.name, size: file.size });
      if (!started.ok) throw new Error(started.data.error || 'Could not start the upload');
      setProgress(`Uploading ${file.size < 1048576 ? Math.max(1, Math.round(file.size / 1024)) + " KB" : (file.size / 1048576).toFixed(1) + " MB"}… keep this page open`);
      const { error } = await supabase.storage.from('product-images').uploadToSignedUrl(started.data.path, started.data.token, file, { contentType: started.data.contentType });
      if (error) throw new Error(error.message || 'The upload failed');
      setProgress('Checking…');
      const done = await call({ action: 'complete', path: started.data.path });
      if (!done.ok) throw new Error(done.data.error || 'The video could not be used');
      add(done.data.url);
    } catch (err) {
      setProblem(err.message || 'The upload failed. Please try again.');
    }
    setBusy(''); setProgress('');
  };

  const addLink = () => {
    const value = String(link || '').trim();
    const item = mediaOf(value);
    if (item.kind === 'image' || item.kind === 'video' && !/^https:\/\//i.test(value)) {
      setProblem(item.kind === 'image' ? 'Paste a YouTube link, a Vimeo link, or a direct link to an MP4/WebM video (https://…)' : 'Video links must start with https://');
      return;
    }
    setProblem(''); add(value); setLink(null);
  };

  return (
    <div className={`${t.box} rounded-lg p-4`} data-testid="gallery-editor">
      <h4 className={`text-sm font-semibold ${t.title} mb-3 flex items-center gap-2`}><ImageIcon className="w-4 h-4" />Product Gallery (photos and videos)</h4>
      <div className="flex flex-wrap gap-2 mb-3">
        {(urls || []).map((url, idx) => {
          const m = mediaOf(url);
          return (
            <div key={`${url}-${idx}`} className="relative group" data-testid="gallery-item" data-kind={m.kind}>
              <div className={`w-20 h-20 rounded-lg border-2 ${t.border} overflow-hidden bg-gray-900 relative`}>
                {m.kind === 'image' && <img src={url} alt={`Gallery ${idx + 1}`} className="w-full h-full object-cover" />}
                {m.kind === 'video' && <video src={`${url}#t=0.1`} preload="metadata" muted playsInline className="w-full h-full object-cover" />}
                {m.kind === 'youtube' && <img src={m.thumb} alt="YouTube video" className="w-full h-full object-cover" />}
                {m.kind === 'vimeo' && <div className="w-full h-full flex items-center justify-center text-white text-[10px] font-semibold">Vimeo</div>}
                {m.kind !== 'image' && <span className="absolute inset-0 flex items-center justify-center"><span className="w-7 h-7 rounded-full bg-black/60 flex items-center justify-center"><Play className="w-3.5 h-3.5 text-white fill-white" /></span></span>}
              </div>
              <button type="button" onClick={() => remove(idx)} aria-label="Remove" className="absolute -top-2 -right-2 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"><X className="w-3 h-3" /></button>
              <div className="flex justify-between mt-1">
                <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label="Move earlier" className="p-0.5 rounded bg-white border border-gray-200 disabled:opacity-30"><ArrowLeft className="w-3 h-3" /></button>
                <span className="text-[10px] text-gray-500 self-center">{idx + 2}</span>
                <button type="button" onClick={() => move(idx, 1)} disabled={idx === urls.length - 1} aria-label="Move later" className="p-0.5 rounded bg-white border border-gray-200 disabled:opacity-30"><ArrowRight className="w-3 h-3" /></button>
              </div>
            </div>
          );
        })}
        <label className={`w-20 h-20 border-2 border-dashed ${t.add} rounded-lg flex flex-col items-center justify-center cursor-pointer transition-colors ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          {busy === 'image' ? <Loader2 className={`w-5 h-5 animate-spin ${t.icon}`} /> : <Plus className={`w-5 h-5 ${t.icon}`} />}
          <span className={`text-[10px] ${t.icon} mt-1`}>Photo</span>
          <input type="file" accept="image/*" onChange={addImage} className="hidden" data-testid="gallery-add-image" />
        </label>
        <label className={`w-20 h-20 border-2 border-dashed ${t.add} rounded-lg flex flex-col items-center justify-center cursor-pointer transition-colors ${busy ? 'opacity-50 pointer-events-none' : ''}`}>
          {busy === 'video' ? <Loader2 className={`w-5 h-5 animate-spin ${t.icon}`} /> : <Film className={`w-5 h-5 ${t.icon}`} />}
          <span className={`text-[10px] ${t.icon} mt-1`}>Video</span>
          <input ref={videoInput} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v" onChange={addVideoFile} className="hidden" data-testid="gallery-add-video" />
        </label>
        <button type="button" onClick={() => setLink(link === null ? '' : null)} className={`w-20 h-20 border-2 border-dashed ${t.add} rounded-lg flex flex-col items-center justify-center transition-colors`} data-testid="gallery-add-link">
          <Link2 className={`w-5 h-5 ${t.icon}`} /><span className={`text-[10px] ${t.icon} mt-1`}>Video link</span>
        </button>
      </div>

      {link !== null && (
        <div className="flex gap-2 mb-3">
          <input value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} placeholder="YouTube, Vimeo or direct .mp4 link" className="flex-1 p-2.5 border border-gray-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#F97316] bg-white" data-testid="gallery-link-input" />
          <button type="button" onClick={addLink} className="px-4 rounded-lg bg-[#F97316] text-white text-sm font-semibold" data-testid="gallery-link-add">Add</button>
        </div>
      )}
      {busy === 'video' && <p className="text-xs text-gray-700 mb-2 flex items-center gap-1.5" role="status" data-testid="gallery-progress"><Loader2 className="w-3.5 h-3.5 animate-spin" />{progress}</p>}
      {problem && <p className="text-xs text-red-600 mb-2" role="alert" data-testid="gallery-problem">{problem}</p>}
      <p className={`text-xs ${t.hint}`}>{description} Items show after the main image, in this order (use the arrows to move them). Videos: MP4 or WebM up to {MAX_VIDEO_MB} MB, or paste a YouTube/Vimeo link for longer videos. MP4 (H.264) plays everywhere; some phone .MOV files do not play in Chrome.</p>
    </div>
  );
}
