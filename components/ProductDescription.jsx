"use client";
import React, { useMemo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { parseDescription, splitLabel } from '@/lib/description';

const COLLAPSE_OVER = 900; // characters: longer descriptions start folded

// **bold** marks become bold text. Everything is rendered as text, never as HTML.
function Inline({ text }) {
  return String(text).split(/(\*\*[^*]+\*\*)/g).map((part, i) => (
    /^\*\*[^*]+\*\*$/.test(part) ? <strong key={i} className="font-semibold text-[#1A1A2E]">{part.slice(2, -2)}</strong> : <React.Fragment key={i}>{part}</React.Fragment>
  ));
}

function Item({ text }) {
  const parts = /\*\*/.test(text) ? null : splitLabel(text);
  return (
    <li className="flex gap-2.5">
      <Check className="w-4 h-4 mt-1 text-[#F97316] shrink-0" aria-hidden="true" />
      <span>{parts ? <><strong className="font-semibold text-[#1A1A2E]">{parts.label}</strong>{parts.sep}{parts.rest}</> : <Inline text={text} />}</span>
    </li>
  );
}

// A product's description as sections, bullet lists and short paragraphs.
export default function ProductDescription({ text, className = '' }) {
  const blocks = useMemo(() => parseDescription(text), [text]);
  const long = String(text || '').length > COLLAPSE_OVER;
  const [open, setOpen] = useState(false);
  if (blocks.length === 0) return null;

  return (
    <div className={className} data-testid="product-description">
      <div className={`relative space-y-3 text-[#4A4A68] leading-relaxed ${long && !open ? 'max-h-72 overflow-hidden' : ''}`} id="product-description-body">
        {blocks.map((b, i) => {
          if (b.type === 'heading') return <h2 key={i} className={`text-base font-bold text-[#1A1A2E] ${i ? 'pt-3' : ''}`} style={{ fontFamily: 'Playfair Display, serif' }}>{b.text}</h2>;
          if (b.type === 'list') return <ul key={i} className="space-y-2">{b.items.map((item, j) => <Item key={j} text={item} />)}</ul>;
          return <p key={i}><Inline text={b.text} /></p>;
        })}
        {long && !open && <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#FAFAFA] to-transparent pointer-events-none" aria-hidden="true" />}
      </div>
      {long && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="product-description-body" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#F97316] hover:underline" data-testid="description-toggle">
          {open ? 'Show less' : 'Read full description'}<ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
    </div>
  );
}
