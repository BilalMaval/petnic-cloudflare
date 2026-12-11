"use client";
import React, { useRef, useState } from 'react';
import { Bold, Eye, EyeOff, Heading2, List } from 'lucide-react';
import ProductDescription from '@/components/ProductDescription';

// Description box with formatting buttons and a live preview of how the
// customer will see it. The marks it adds are plain text (## heading, - bullet,
// **bold**), so a description is still readable if it is edited elsewhere.
export default function DescriptionEditor({ value, onChange }) {
  const ref = useRef(null);
  const [preview, setPreview] = useState(true);

  // Runs `change(selectedText)` on the selected text, or the lines it touches.
  const edit = (change, { wholeLines = false } = {}) => {
    const el = ref.current;
    const text = value || '';
    let start = el?.selectionStart ?? text.length;
    let end = el?.selectionEnd ?? text.length;
    if (wholeLines) {
      start = text.lastIndexOf('\n', start - 1) + 1;
      const nl = text.indexOf('\n', end);
      end = nl === -1 ? text.length : nl;
    }
    const next = text.slice(0, start) + change(text.slice(start, end)) + text.slice(end);
    onChange(next);
    requestAnimationFrame(() => { el?.focus(); });
  };

  const heading = () => edit((t) => (t.trim() ? t.split('\n').map((l) => (/^\s*##\s/.test(l) ? l.replace(/^\s*##\s+/, '') : `## ${l.replace(/^\s*(?:[-*•]\s+)/, '')}`)).join('\n') : '## Heading'), { wholeLines: true });
  const bullets = () => edit((t) => (t.trim() ? t.split('\n').map((l) => (l.trim() === '' ? l : /^\s*[-*•]\s/.test(l) ? l.replace(/^\s*[-*•]\s+/, '') : `- ${l.replace(/^\s*##\s+/, '')}`)).join('\n') : '- Item\n- Item'), { wholeLines: true });
  const bold = () => edit((t) => (t ? (/^\*\*[^*]+\*\*$/.test(t) ? t.slice(2, -2) : `**${t}**`) : '**bold text**'));

  const btn = 'inline-flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 bg-white rounded-lg text-xs font-semibold text-gray-700 hover:border-[#F97316] hover:text-[#F97316]';
  return (
    <div data-testid="description-editor">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <button type="button" onClick={heading} className={btn} title="Turn the selected line into a section heading"><Heading2 className="w-3.5 h-3.5" />Heading</button>
        <button type="button" onClick={bullets} className={btn} title="Turn the selected lines into bullet points"><List className="w-3.5 h-3.5" />Bullets</button>
        <button type="button" onClick={bold} className={btn} title="Bold the selected words"><Bold className="w-3.5 h-3.5" />Bold</button>
        <button type="button" onClick={() => setPreview((p) => !p)} className={`${btn} ml-auto`}>{preview ? <><EyeOff className="w-3.5 h-3.5" />Hide preview</> : <><Eye className="w-3.5 h-3.5" />Show preview</>}</button>
      </div>
      <div className={preview ? 'grid md:grid-cols-2 gap-3' : ''}>
        <textarea ref={ref} rows={12} value={value} onChange={(e) => onChange(e.target.value)} placeholder={'Write a short intro.\n\n## A section heading\n- A bullet point\n- Another bullet point'} className="w-full p-3 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-[#F97316] text-sm font-mono" data-testid="description-input" />
        {preview && (
          <div className="border border-dashed border-gray-300 rounded-lg p-4 bg-[#FAFAFA] max-h-[22rem] overflow-y-auto" data-testid="description-preview">
            <p className="text-[10px] uppercase tracking-wide text-gray-400 mb-2">What customers see</p>
            {(value || '').trim() ? <ProductDescription text={value} /> : <p className="text-sm text-gray-400">Nothing to show yet.</p>}
          </div>
        )}
      </div>
      <p className="text-xs text-gray-500 mt-2">Leave a blank line between paragraphs. Start a line with <code>##</code> for a heading, <code>-</code> for a bullet, and wrap words in <code>**</code> to make them bold. Older descriptions are laid out automatically.</p>
    </div>
  );
}
